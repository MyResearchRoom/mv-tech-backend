const { Op } = require("sequelize");
const {
  sequelize,
  Client,
  Company,
  CompanyGstRegistration,
  ClientPurchaseOrder,
  MasterDropdownValue,
  SalesOrder,
  SalesOrderItem,
  WorkOrder,
} = require("../models");
const { logActivity } = require("./activityLogService");
const { ACTIVITY_ACTIONS, MASTER_TYPE_CODES } = require("../utils/constants");
const { resolveMasterFields } = require("../utils/masterDropdownFields");

/*
 * Sales order (order acceptance) against a client purchase order.
 *  - One live sales order (DRAFT / CONFIRMED / COMPLETED) per PO; a CANCELLED one frees the PO.
 *  - Lines are copied from the PO when the sales order is created and never change afterwards:
 *      PO item          → ITEM line (rate = unit price, GST % of the item)
 *      its labour part  → INSTALLATION line ("Installation charges - <item>", SAC 9954, labour GST %)
 *      PO other charge  → OTHER_CHARGE line
 *    The PO's discount is carried over, so the bill total equals the PO value.
 *  - Same GST state for us and the client → CGST + SGST/UTGST, else IGST.
 *  - Status: DRAFT (header editable) → CONFIRMED (locked; work orders can be raised) → COMPLETED,
 *    or CANCELLED with a reason (not while it has work orders).
 *  - While a PO has a live sales order, the PO can't be edited or deleted (clientPurchaseOrderService).
 *  soNumber: SO/00001/26-27, a running number per Indian financial year of the order date.
 *  Bill type: billTypeId of master_dropdown_values (BILL_TYPE); billType keeps its name.
 *    A new sales order defaults to "Credit".
 *  A PO of a direct quotation has no project: its sales order has no projectId (directQuotationId
 *  instead of quotationId), is logged against the client, and can't have work orders.
 */

const INSTALLATION_SAC = "9954";
const LIVE = SalesOrder.LIVE_STATUSES;
const DEFAULT_BILL_TYPE = "Credit";

const DEFAULT_TERMS = [
  "This order is accepted against your purchase order referred above and our approved quotation.",
  "Material will be supplied of the make / model mentioned above. Any change needs your written approval.",
  "Delivery and installation schedule starts from receipt of advance and site readiness.",
  "Taxes as applicable at the time of invoicing.",
  "Goods once delivered at site are in the customer's safe custody until handover.",
  "Any work outside this order will be carried out against a separate order.",
  "Subject to Pune jurisdiction.",
].join("\n");

const httpError = (status, message) => Object.assign(new Error(message), { status });
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const textOrNull = (value) => {
  const text = value === undefined || value === null ? "" : String(value).trim();
  return text || null;
};
const ddmmyyyy = (value) => {
  const [y, m, d] = String(value || "").slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : "";
};

/** Indian financial year of a YYYY-MM-DD date: "26-27" for 1 Apr 2026 – 31 Mar 2027. */
const financialYear = (value) => {
  const [y, m] = String(value || new Date().toISOString()).slice(0, 10).split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
};

const nextSoNumber = async (soDate, transaction) => {
  const fy = financialYear(soDate);
  const last = await SalesOrder.findOne({
    where: { soNumber: { [Op.like]: `SO/%/${fy}` } },
    attributes: ["soNumber"],
    order: [["id", "DESC"]],
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  const lastNo = last ? Number(String(last.soNumber).split("/")[1]) || 0 : 0;
  return `SO/${String(lastNo + 1).padStart(5, "0")}/${fy}`;
};

const describe = (item) =>
  [item.name, item.brand, item.modelNumber].filter((part) => part && String(part).trim() && part !== "—").join(" - ");

/** PO items → sales order lines (quantity 0 = not ordered, left out). */
const linesFromPurchaseOrder = (poItems = []) => {
  const lines = [];
  poItems
    .filter((item) => Number(item.quantity) > 0)
    .forEach((item) => {
      const quantity = round2(item.quantity);
      const base = { purchaseOrderItemId: item.id, itemCode: item.itemCode || null, masterListId: item.masterListId || null, unit: item.unit || "Nos", quantity };
      if (item.lineType === "OTHER_CHARGE") {
        lines.push({ ...base, lineType: "OTHER_CHARGE", description: item.name, hsnSac: item.hsnCode || null, rate: round2(item.unitPrice), gstRate: round2(item.gstRate) });
        return;
      }
      lines.push({ ...base, lineType: "ITEM", description: describe(item).slice(0, 500), hsnSac: item.hsnCode || null, rate: round2(item.unitPrice), gstRate: round2(item.gstRate) });
      if (Number(item.labourInstallationCharge) > 0) {
        lines.push({
          ...base,
          lineType: "INSTALLATION",
          description: `Installation charges - ${item.name}`.slice(0, 500),
          hsnSac: INSTALLATION_SAC,
          rate: round2(item.labourInstallationCharge),
          gstRate: round2(item.labourInstallationGstPercent),
        });
      }
    });
  return lines.map((line, index) => {
    const amount = round2(line.quantity * line.rate);
    return { ...line, amount, gstAmount: round2((amount * line.gstRate) / 100), sortOrder: index + 1 };
  });
};

const totalsOf = (lines, intraState, discountAmount) => {
  const subTotal = round2(lines.reduce((sum, line) => sum + Number(line.amount), 0));
  const gstTotal = round2(lines.reduce((sum, line) => sum + Number(line.gstAmount), 0));
  const cgst = intraState ? round2(gstTotal / 2) : 0;
  const discount = round2(discountAmount || 0);
  return {
    subTotal,
    gstTotal,
    cgst,
    sgst: intraState ? round2(gstTotal - cgst) : 0,
    igst: intraState ? 0 : gstTotal,
    discountAmount: discount,
    grandTotal: round2(subTotal + gstTotal - discount),
  };
};

const stateCodeOf = (gstin) => (/^\d{2}/.test(String(gstin || "")) ? String(gstin).slice(0, 2) : "");
const sameText = (a, b) => Boolean(a) && String(a).trim().toLowerCase() === String(b || "").trim().toLowerCase();

/** Our company and the customer in the same GST state → intra-state (CGST + SGST). */
const decideIntraState = async (companyId, billingGstin, client, transaction) => {
  const customerCode = stateCodeOf(billingGstin) || stateCodeOf(client?.gstin) || String(client?.stateCode || "");
  const company = companyId
    ? await Company.findByPk(companyId, {
        attributes: ["id", "state"],
        include: [{ model: CompanyGstRegistration, as: "gstRegistrations", attributes: ["gstin", "state"] }],
        transaction,
      })
    : null;
  const ourCodes = (company?.gstRegistrations || []).map((row) => stateCodeOf(row.gstin)).filter(Boolean);
  if (customerCode && ourCodes.length) return ourCodes.includes(customerCode);
  return sameText(company?.state, client?.state) || !company;
};

// project sales order → project timeline; direct-quotation sales order (no project) → client timeline
const logSalesOrder = (so, action, text, userId, transaction, extra = {}) =>
  logActivity(
    {
      entityType: so.projectId ? "project" : "client",
      entityId: so.projectId || so.clientId,
      action,
      details: `Sales order ${so.soNumber} ${text}`,
      metadata: {
        salesOrderId: so.id,
        soNumber: so.soNumber,
        purchaseOrderId: so.purchaseOrderId,
        clientId: so.clientId,
        projectId: so.projectId,
        directQuotationId: so.directQuotationId,
        ...extra,
      },
      userId,
    },
    transaction
  );

const PO_INCLUDE = [
  { association: "items", separate: true, order: [["sortOrder", "ASC"], ["id", "ASC"]] },
  { association: "client" },
  { association: "project", attributes: ["id", "code", "name", "location", "companyId"] },
  { association: "quotation", attributes: ["id", "quotationCode"] },
  { association: "directQuotation", attributes: ["id", "quotationCode"] },
];

const quotationCodeOf = (row) => row.quotation?.quotationCode || row.directQuotation?.quotationCode || null;

const loadPurchaseOrder = async (purchaseOrderId, transaction) => {
  const po = await ClientPurchaseOrder.findByPk(purchaseOrderId, {
    include: PO_INCLUDE,
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!po) throw httpError(404, "Purchase order not found.");
  return po;
};

const liveSalesOrderOf = (purchaseOrderId, transaction, exceptId) =>
  SalesOrder.findOne({
    where: { purchaseOrderId, status: LIVE, ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}) },
    attributes: ["id", "soNumber", "status"],
    transaction,
  });

/* ---------------- header ---------------- */

const HEADER_FIELDS = [
  "soDate", "paymentTerm", "grLrNo", "destination", "billingName", "billingAddress",
  "billingGstin", "contactPerson", "shippingName", "shippingAddress", "remarks", "termsAndConditions",
];

// billTypeId only when sent (create keeps the default); its name is filled in by withBillType()
const readHeader = (body, { partial = false } = {}) => {
  const header = {};
  HEADER_FIELDS.forEach((key) => {
    if (!partial || body[key] !== undefined) header[key] = textOrNull(body[key]);
  });
  if (body.billTypeId !== undefined) header.billTypeId = body.billTypeId === "" ? null : body.billTypeId;
  if ("billingGstin" in header && header.billingGstin) header.billingGstin = header.billingGstin.toUpperCase();
  if ("soDate" in header && !header.soDate) throw httpError(400, "Order date is required.");
  if ("billingName" in header && !header.billingName) throw httpError(400, "Customer name is required.");
  if ("billingAddress" in header && !header.billingAddress) throw httpError(400, "Billing address is required.");
  if ("shippingAddress" in header && !header.shippingAddress) throw httpError(400, "Shipping address is required.");
  return header;
};

const defaultRemarks = (po) =>
  `Being Sales Order Generated vide Ref No :: ${po.clientPoNumber || po.poCode}  Dated :: ${ddmmyyyy(po.clientPoDate)}`;

/** The "Credit" bill type of master_dropdown_values, if it still exists. */
const defaultBillType = (transaction) =>
  MasterDropdownValue.findOne({
    where: { typeCode: MASTER_TYPE_CODES.BILL_TYPE, name: DEFAULT_BILL_TYPE },
    attributes: ["id", "name"],
    transaction,
  });

/** Checks billTypeId is a BILL_TYPE value and copies its name into billType (400 otherwise). */
const withBillType = (header, transaction) =>
  "billTypeId" in header ? resolveMasterFields("SalesOrder", header, { transaction }) : header;

const defaultHeader = (po, billType) => {
  const client = po.client || {};
  return {
    soDate: new Date().toISOString().slice(0, 10),
    billTypeId: billType?.id ?? null,
    billType: billType?.name ?? null,
    paymentTerm: null,
    grLrNo: null,
    destination: client.city || null,
    billingName: client.legalName || client.name || null,
    billingAddress:
      client.billingAddress || [client.location, client.city, client.state, client.pinCode].filter(Boolean).join(", ") || null,
    billingGstin: client.gstin || null,
    contactPerson: client.contactPerson || null,
    shippingName: po.project?.name || client.name || null,
    shippingAddress: po.deliveryLocation || po.project?.location || client.billingAddress || null,
    remarks: defaultRemarks(po),
    termsAndConditions: DEFAULT_TERMS,
  };
};

/* ---------------- reads ---------------- */

const DETAIL_INCLUDE = [
  { association: "items", separate: true, order: [["sortOrder", "ASC"], ["id", "ASC"]] },
  { association: "client", attributes: ["id", "clientCode", "name", "gstin", "state"] },
  { association: "project", attributes: ["id", "code", "name"], include: [{ association: "sourceTower", attributes: ["id", "towerName"] }] },
  { association: "purchaseOrder", attributes: ["id", "poCode", "clientPoNumber", "clientPoDate", "grandTotal", "updatedAt"] },
  { association: "quotation", attributes: ["id", "quotationCode"] },
  { association: "directQuotation", attributes: ["id", "quotationCode"] },
  { association: "billTypeMaster", attributes: ["id", "typeCode", "name"] },
  { association: "creator", attributes: ["id", "name"] },
  { association: "updater", attributes: ["id", "name"] },
  { association: "confirmer", attributes: ["id", "name"] },
  { association: "canceller", attributes: ["id", "name"] },
  {
    association: "workOrders",
    separate: true,
    attributes: ["id", "woNumber", "status", "issuedToType", "teamName", "contractorName", "salesOrderId", "woDate"],
    order: [["id", "ASC"]],
  },
];

// flat fields the screens / PDF read, plus a simple history from the timestamps
const format = (row) => {
  const data = row.toJSON();
  const po = data.purchaseOrder || {};
  const history = [
    { at: data.createdAt, label: `Created from PO ${po.poCode || ""}`.trim(), by: data.creator?.name || "" },
    data.confirmedAt && { at: data.confirmedAt, label: "Confirmed", by: data.confirmer?.name || "" },
    data.completedAt && { at: data.completedAt, label: "Marked completed", by: data.updater?.name || "" },
    data.cancelledAt && { at: data.cancelledAt, label: `Cancelled: ${data.cancelReason || ""}`, by: data.canceller?.name || "" },
  ].filter(Boolean);
  return {
    ...data,
    poCode: po.poCode || "",
    clientPoNumber: po.clientPoNumber || "",
    clientPoDate: po.clientPoDate || null,
    poUpdatedAt: po.updatedAt || null,
    clientName: data.client?.name || "",
    projectCode: data.project?.code || "",
    projectName: data.project?.name || "",
    towerName: data.project?.sourceTower?.towerName || "",
    quotationCode: quotationCodeOf(data) || "",
    history,
  };
};

exports.getById = async (id) => {
  const so = await SalesOrder.findByPk(id, { include: DETAIL_INCLUDE });
  if (!so) throw httpError(404, "Sales order not found.");
  return format(so);
};

// ?clientId= &projectId= &purchaseOrderId= &status=
exports.list = async ({ clientId, projectId, purchaseOrderId, status } = {}) => {
  const where = {};
  if (clientId) where.clientId = clientId;
  if (projectId) where.projectId = projectId;
  if (purchaseOrderId) where.purchaseOrderId = purchaseOrderId;
  if (status) where.status = status;
  const rows = await SalesOrder.findAll({
    where,
    include: DETAIL_INCLUDE.filter((include) => !["items", "workOrders"].includes(include.association)),
    order: [["createdAt", "DESC"], ["id", "DESC"]],
  });
  return rows.map(format);
};

/**
 * Everything the Create form needs for a PO: default header, lines and totals.
 * 409 when the PO already has a live sales order.
 */
exports.getDraft = async (purchaseOrderId) => {
  const po = await loadPurchaseOrder(purchaseOrderId);
  const existing = await liveSalesOrderOf(po.id);
  if (existing) throw httpError(409, `Sales order ${existing.soNumber} already exists for this purchase order.`);

  const header = defaultHeader(po, await defaultBillType());
  const companyId = po.companyId ?? po.project?.companyId ?? po.client?.companyId ?? null;
  const intraState = await decideIntraState(companyId, header.billingGstin, po.client);
  const lines = linesFromPurchaseOrder(po.items);
  return {
    purchaseOrder: {
      id: po.id,
      poCode: po.poCode,
      clientPoNumber: po.clientPoNumber,
      clientPoDate: po.clientPoDate,
      grandTotal: round2(po.grandTotal),
      project: po.project ? { id: po.project.id, code: po.project.code, name: po.project.name } : null,
      quotationSource: po.quotationSource,
      quotationCode: quotationCodeOf(po),
    },
    header,
    intraState,
    lines,
    ...totalsOf(lines, intraState, po.discountAmount),
  };
};

/* ---------------- create / edit ---------------- */

// body: { purchaseOrderId, soDate, billTypeId?, paymentTerm?, grLrNo?, destination?, billingName, billingAddress,
//         billingGstin?, contactPerson?, shippingName?, shippingAddress, remarks?, termsAndConditions? }
exports.create = (body, userId) =>
  sequelize.transaction(async (transaction) => {
    const po = await loadPurchaseOrder(body.purchaseOrderId, transaction);
    const existing = await liveSalesOrderOf(po.id, transaction);
    if (existing) throw httpError(409, `Sales order ${existing.soNumber} already exists for this purchase order.`);

    const lines = linesFromPurchaseOrder(po.items);
    if (!lines.length) throw httpError(400, "This purchase order has no ordered quantity.");

    const header = { ...defaultHeader(po, await defaultBillType(transaction)), ...readHeader(body) };
    await withBillType(header, transaction);
    if (!header.remarks) header.remarks = defaultRemarks(po);
    const companyId = po.companyId ?? po.project?.companyId ?? po.client?.companyId ?? null;
    const intraState = await decideIntraState(companyId, header.billingGstin, po.client, transaction);

    const so = await SalesOrder.create(
      {
        ...header,
        soNumber: await nextSoNumber(header.soDate, transaction),
        status: "DRAFT",
        companyId,
        clientId: po.clientId,
        projectId: po.projectId,
        purchaseOrderId: po.id,
        quotationId: po.quotationId,
        directQuotationId: po.directQuotationId,
        intraState,
        ...totalsOf(lines, intraState, po.discountAmount),
        poValue: round2(po.grandTotal),
        createdBy: userId,
        updatedBy: userId,
      },
      { transaction }
    );
    await SalesOrderItem.bulkCreate(lines.map((line) => ({ ...line, salesOrderId: so.id })), { transaction });
    await logSalesOrder(so, ACTIVITY_ACTIONS.SO_CREATED, `created from purchase order ${po.poCode}`, userId, transaction, {
      poCode: po.poCode,
      grandTotal: so.grandTotal,
    });
    return so.id;
  });

// Header fields only, while DRAFT (lines always stay as on the PO).
exports.update = (id, body, userId) =>
  sequelize.transaction(async (transaction) => {
    const so = await SalesOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!so) throw httpError(404, "Sales order not found.");
    if (so.status !== "DRAFT") throw httpError(409, "Only a draft sales order can be edited.");

    const header = await withBillType(readHeader(body, { partial: true }), transaction);
    const changes = { ...header, updatedBy: userId };
    if ("billingGstin" in header) {
      const client = await Client.findByPk(so.clientId, { attributes: ["id", "gstin", "state", "stateCode"], transaction });
      const intraState = await decideIntraState(so.companyId, header.billingGstin, client, transaction);
      const items = await SalesOrderItem.findAll({ where: { salesOrderId: so.id }, attributes: ["amount", "gstAmount"], transaction });
      Object.assign(changes, { intraState, ...totalsOf(items, intraState, so.discountAmount) });
    }
    await so.update(changes, { transaction });
    await logSalesOrder(so, ACTIVITY_ACTIONS.SO_UPDATED, "updated", userId, transaction);
    return so.id;
  });

/* ---------------- status ---------------- */

const lockSalesOrder = async (id, transaction) => {
  const so = await SalesOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!so) throw httpError(404, "Sales order not found.");
  return so;
};

exports.confirm = (id, userId) =>
  sequelize.transaction(async (transaction) => {
    const so = await lockSalesOrder(id, transaction);
    if (so.status !== "DRAFT") throw httpError(409, "Only a draft sales order can be confirmed.");
    const po = await ClientPurchaseOrder.findByPk(so.purchaseOrderId, { attributes: ["id", "grandTotal"], transaction });
    if (!po) throw httpError(409, "The purchase order of this sales order no longer exists. Cancel this sales order.");
    await so.update({ status: "CONFIRMED", confirmedAt: new Date(), confirmedBy: userId, updatedBy: userId }, { transaction });
    await logSalesOrder(so, ACTIVITY_ACTIONS.SO_CONFIRMED, "confirmed", userId, transaction);
    return so.id;
  });

// All its work orders must be completed / closed / cancelled.
exports.complete = (id, userId) =>
  sequelize.transaction(async (transaction) => {
    const so = await lockSalesOrder(id, transaction);
    if (so.status !== "CONFIRMED") throw httpError(409, "Only a confirmed sales order can be marked completed.");
    const open = await WorkOrder.findAll({
      where: { salesOrderId: so.id, status: ["DRAFT", "ISSUED", "IN_PROGRESS"] },
      attributes: ["woNumber"],
      transaction,
    });
    if (open.length) {
      throw httpError(409, `Complete or cancel its work orders first (${open.map((wo) => wo.woNumber).join(", ")}).`);
    }
    await so.update({ status: "COMPLETED", completedAt: new Date(), updatedBy: userId }, { transaction });
    await logSalesOrder(so, ACTIVITY_ACTIONS.SO_COMPLETED, "marked completed", userId, transaction);
    return so.id;
  });

// Draft or confirmed, with no live work order. Frees the PO for a new sales order.
exports.cancel = (id, reason, userId) =>
  sequelize.transaction(async (transaction) => {
    const so = await lockSalesOrder(id, transaction);
    if (!["DRAFT", "CONFIRMED"].includes(so.status)) throw httpError(409, "This sales order can no longer be cancelled.");
    const text = textOrNull(reason);
    if (!text) throw httpError(400, "Enter the reason for cancelling.");
    const live = await WorkOrder.findAll({
      where: { salesOrderId: so.id, status: { [Op.ne]: "CANCELLED" } },
      attributes: ["woNumber"],
      transaction,
    });
    if (live.length) throw httpError(409, `Cancel its work orders first (${live.map((wo) => wo.woNumber).join(", ")}).`);
    await so.update(
      { status: "CANCELLED", cancelledAt: new Date(), cancelledBy: userId, cancelReason: text.slice(0, 500), updatedBy: userId },
      { transaction }
    );
    await logSalesOrder(so, ACTIVITY_ACTIONS.SO_CANCELLED, `cancelled: ${text}`, userId, transaction, { reason: text });
    return so.id;
  });

/** For clientPurchaseOrderService: the PO's live sales order, if any. */
exports.liveSalesOrderOf = liveSalesOrderOf;
exports.financialYear = financialYear;
exports.httpError = httpError;
