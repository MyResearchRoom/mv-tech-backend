const { Op } = require("sequelize");
const {
  sequelize,
  Client,
  ClientDocument,
  Company,
  CompanyGstRegistration,
  MasterDropdownValue,
  SalesOrder,
  SalesOrderItem,
  WorkOrder,
} = require("../models");
const { logActivity } = require("./activityLogService");
const clientDocumentService = require("./clientDocumentService");
// quotation-line helpers (loadQuotation, linesOf, buildLines, ...): same rules the client PO used
const quotationLines = require("./clientPurchaseOrderService");
const towerProjects = require("./towerProjectService");
const { ACTIVITY_ACTIONS, MASTER_TYPE_CODES } = require("../utils/constants");
const { resolveMasterFields } = require("../utils/masterDropdownFields");

/*
 * Sales order against an accepted quotation. It also holds the client's purchase order:
 * there is no separate PO record any more.
 *  - One live sales order (DRAFT / CONFIRMED / COMPLETED) per quotation; a CANCELLED one frees it.
 *  - Quotation: PROJECT (a project's accepted quotation, quotationId) or DIRECT (an accepted direct
 *    quotation of the Quotations page, directQuotationId; no project, no labour).
 *  - Client's PO: clientPoNumber (optional, not used twice by one client's live sales orders),
 *    clientPoDate (required), receivedOn, the PO document (client_documents.salesOrderId).
 *  - Lines come from the quotation lines with the client's ordered quantity (less, same or more than
 *    quoted; 0 leaves the line out). Rate, GST % and labour come from the quotation, never the request.
 *      quotation item          → ITEM line: material rate, GST % on material
 *      quotation other charge  → OTHER_CHARGE line
 *    The sales order is MATERIAL ONLY: bill total = material + GST on material, less the quotation's
 *    discount share. Labour & installation for the ordered quantity (labourRate, labourGstRate,
 *    labourAmount, labourGstAmount on the ITEM line; labourSubTotal / labourGstTotal on the order) is
 *    kept for the work order. poValue = the client's whole order (material + labour + GST − discount).
 *    (Sales orders made before this change may still have INSTALLATION lines and a purchaseOrderId.)
 *  - Same GST state for us and the client → CGST + SGST/UTGST, else IGST.
 *  - Status: DRAFT (everything editable) → CONFIRMED (locked; work orders can be raised) → COMPLETED,
 *    or CANCELLED with a reason (not while it has work orders).
 *  soNumber: SO/00001/26-27, a running number per Indian financial year of the order date.
 *  Bill type: billTypeId of master_dropdown_values (BILL_TYPE); billType keeps its name. Default "Credit".
 */

const LIVE = SalesOrder.LIVE_STATUSES;
const DEFAULT_BILL_TYPE = "Credit";
const SOURCE_DIRECT = quotationLines.SOURCE_DIRECT;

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

/* ---------------- lines and totals ---------------- */

/**
 * Quotation lines with the ordered quantity (quotationLines.buildLines) → sales order lines.
 * Material only in amount / gstAmount; labour & installation kept on the ITEM line for the work order.
 */
const soLinesOf = (lines) =>
  lines.map((line, index) => {
    const isCharge = line.lineType === "OTHER_CHARGE";
    return {
      quotationItemId: line.quotationItemId || null,
      estimationItemId: line.estimationItemId || null,
      directQuotationItemId: line.directQuotationItemId || null,
      lineType: isCharge ? "OTHER_CHARGE" : "ITEM",
      masterListId: line.masterListId || null,
      itemCode: line.itemCode || null,
      name: line.name ? String(line.name).slice(0, 255) : null,
      brand: line.brand || null,
      modelNumber: line.modelNumber || null,
      description: (isCharge ? String(line.name || "") : describe(line)).slice(0, 500) || "—",
      hsnSac: line.hsnCode || null,
      unit: line.unit || "Nos",
      quotedQuantity: round2(line.quotedQuantity),
      quantity: round2(line.quantity),
      rate: round2(line.unitPrice),
      gstRate: round2(line.gstRate),
      amount: round2(line.taxableAmount),
      gstAmount: round2(line.gstAmount),
      labourRate: isCharge ? 0 : round2(line.labourInstallationCharge || 0),
      labourGstRate: isCharge ? 0 : round2(line.labourInstallationGstPercent || 0),
      labourAmount: isCharge ? 0 : round2(line.labourInstallationAmount || 0),
      labourGstAmount: isCharge ? 0 : round2(line.labourInstallationGstAmount || 0),
      sortOrder: index + 1,
    };
  });

// Bill totals of the lines (material + GST on material; older orders: also their INSTALLATION lines),
// plus the labour kept for reference.
const totalsOf = (lines, intraState, discountAmount) => {
  const sum = (field) => round2(lines.reduce((total, line) => total + Number(line[field] || 0), 0));
  const subTotal = sum("amount");
  const gstTotal = sum("gstAmount");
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
    labourSubTotal: sum("labourAmount"),
    labourGstTotal: sum("labourGstAmount"),
  };
};

/** The quotation's discount share, applied to the material value. */
const materialDiscount = (lines, share) =>
  round2(lines.reduce((sum, line) => sum + Number(line.amount) + Number(line.gstAmount), 0) * share);

/** Totals of a new set of lines, with the whole order value (material + labour) as poValue. */
const orderTotals = (quotationLineRows, soLines, intraState, quotation) => {
  const share = quotationLines.discountShare(quotation);
  return {
    ...totalsOf(soLines, intraState, materialDiscount(soLines, share)),
    poValue: quotationLines.orderTotalsOf(quotationLineRows, share).grandTotal,
  };
};

/* ---------------- GST state ---------------- */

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

/* ---------------- activity ---------------- */

// project sales order → project timeline; direct-quotation sales order (no project) → client timeline
const logSalesOrder = (so, action, text, userId, transaction, extra = {}) =>
  logActivity(
    {
      entityType: so.projectId ? "project" : "client",
      entityId: so.projectId || so.clientId,
      action,
      details: `Sales order ${so.soNumber}${so.clientPoNumber ? ` (client PO ${so.clientPoNumber})` : ""} ${text}`,
      metadata: {
        salesOrderId: so.id,
        soNumber: so.soNumber,
        clientPoNumber: so.clientPoNumber,
        clientId: so.clientId,
        projectId: so.projectId,
        quotationSource: so.quotationSource,
        quotationId: so.quotationId,
        directQuotationId: so.directQuotationId,
        ...extra,
      },
      userId,
    },
    transaction
  );

/* ---------------- quotation ---------------- */

const quotationWhere = (source, quotationId) =>
  source === SOURCE_DIRECT ? { directQuotationId: quotationId } : { quotationId };

/** The quotation's live sales order, if any (optionally leaving one out). */
const liveForQuotation = (source, quotationId, transaction, exceptId) =>
  SalesOrder.findOne({
    where: { ...quotationWhere(source, quotationId), status: LIVE, ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}) },
    attributes: ["id", "soNumber", "status"],
    transaction,
  });

const quotationIdOf = (so) => (so.quotationSource === SOURCE_DIRECT ? so.directQuotationId : so.quotationId);

const quotationSummary = (quotation) => ({
  id: quotation.id,
  quotationCode: quotation.quotationCode,
  title: quotation.title,
  grandTotal: round2(quotation.grandTotal),
  discountAmount: round2(quotation.discountAmount || 0),
  deliveryLocation: quotationLines.quotationDeliveryLocation(quotation),
  acceptedAt: quotation.acceptedAt,
});

const projectSummary = (project) =>
  project ? { id: project.id, code: project.code, name: project.name, location: project.location } : null;

/** Quotation lines with a quantity each (lineKey → quantity; quoted quantity when not in the map). */
const withQuantities = (sourceLines, quantityOf) =>
  sourceLines.map((line) => {
    const quantity = quantityOf(line);
    return { ...line, quantity, ...quotationLines.calculateLine({ ...line, quantity }) };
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

// the client's PO details
const readClientPo = (body, { partial = false } = {}) => {
  const out = {};
  ["clientPoNumber", "clientPoDate", "receivedOn"].forEach((key) => {
    if (!partial || body[key] !== undefined) out[key] = textOrNull(body[key]);
  });
  if ("clientPoNumber" in out && out.clientPoNumber) out.clientPoNumber = out.clientPoNumber.slice(0, 100);
  if ("clientPoDate" in out && !out.clientPoDate) throw httpError(400, "Client PO date is required.");
  return out;
};

// the client PO number is optional, but one client can't use the same number on two live sales orders
const assertClientPoNumberFree = async (clientId, clientPoNumber, exceptId, transaction) => {
  if (!clientPoNumber) return;
  const other = await SalesOrder.findOne({
    where: { clientId, clientPoNumber, status: LIVE, ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}) },
    attributes: ["soNumber"],
    transaction,
  });
  if (other) throw httpError(409, `Client PO number "${clientPoNumber}" is already used on sales order ${other.soNumber}.`);
};

const defaultRemarks = ({ clientPoNumber, clientPoDate, quotationCode }) =>
  `Being Sales Order Generated vide Ref No :: ${clientPoNumber || quotationCode || "—"}  Dated :: ${ddmmyyyy(clientPoDate)}`;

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

// client, project (or null) and the quotation's delivery location
const defaultHeader = ({ client = {}, project = null, deliveryLocation = null }, billType) => ({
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
  shippingName: project?.name || client.name || null,
  shippingAddress: deliveryLocation || project?.location || client.billingAddress || null,
  remarks: null,
  termsAndConditions: DEFAULT_TERMS,
});

/* ---------------- reads ---------------- */

const DETAIL_INCLUDE = [
  { association: "items", separate: true, order: [["sortOrder", "ASC"], ["id", "ASC"]] },
  { association: "client", attributes: ["id", "clientCode", "name", "gstin", "state"] },
  { association: "project", attributes: ["id", "code", "name"], include: [{ association: "sourceTower", attributes: ["id", "towerName"] }] },
  {
    association: "quotation",
    attributes: ["id", "quotationCode"],
    // the floors the quotation covers (none = every floor): a tower can have several floor-wise orders
    include: [{ association: "floors", attributes: ["floorLabel", "sortOrder"], separate: true }],
  },
  { association: "directQuotation", attributes: ["id", "quotationCode", "title"] },
  { association: "poDocument", attributes: ["id", "fileName", "contentType"] },
  { association: "billTypeMaster", attributes: ["id", "typeCode", "name"] },
  { association: "creator", attributes: ["id", "name"] },
  { association: "updater", attributes: ["id", "name"] },
  { association: "confirmer", attributes: ["id", "name"] },
  { association: "canceller", attributes: ["id", "name"] },
  {
    association: "workOrders",
    separate: true,
    attributes: ["id", "woNumber", "status", "salesOrderId", "woDate", "clientWoNumber", "installationCompanyId", "companyId"],
    include: [{ association: "installationCompany", attributes: ["id", "companyName"] }],
    order: [["id", "ASC"]],
  },
];

const quotationCodeOf = (row) => row.quotation?.quotationCode || row.directQuotation?.quotationCode || null;

// flat fields the screens / PDF read, plus a simple history from the timestamps
const format = (row) => {
  const { poDocument, ...data } = row.toJSON();
  const quotationCode = quotationCodeOf(data) || "";
  const history = [
    { at: data.createdAt, label: `Created against quotation ${quotationCode}`.trim(), by: data.creator?.name || "" },
    data.confirmedAt && { at: data.confirmedAt, label: "Confirmed", by: data.confirmer?.name || "" },
    data.completedAt && { at: data.completedAt, label: "Marked completed", by: data.updater?.name || "" },
    data.cancelledAt && { at: data.cancelledAt, label: `Cancelled: ${data.cancelReason || ""}`, by: data.canceller?.name || "" },
  ].filter(Boolean);
  return {
    ...data,
    clientName: data.client?.name || "",
    projectCode: data.project?.code || "",
    projectName: data.project?.name || "",
    towerName: data.project?.sourceTower?.towerName || "",
    quotationCode,
    // "Floors 1, 2, 3" / "All floors" (tower quotation); "" for a direct quotation
    floorsText: data.quotation ? towerProjects.floorsText(data.quotation.floors) : "",
    hasPoDocument: Boolean(poDocument),
    poDocumentName: poDocument?.fileName || null,
    history,
  };
};

exports.getById = async (id) => {
  const so = await SalesOrder.findByPk(id, { include: DETAIL_INCLUDE });
  if (!so) throw httpError(404, "Sales order not found.");
  return format(so);
};

// ?clientId= &projectId= &status=
exports.list = async ({ clientId, projectId, status } = {}) => {
  const where = {};
  if (clientId) where.clientId = clientId;
  if (projectId) where.projectId = projectId;
  if (status) where.status = status;
  const rows = await SalesOrder.findAll({
    where,
    include: DETAIL_INCLUDE.filter((include) => !["items", "workOrders"].includes(include.association)),
    order: [["createdAt", "DESC"], ["id", "DESC"]],
  });
  return rows.map(format);
};

/** The client's PO file: { fileName, contentType, file }. */
exports.getDocument = async (id) => {
  const so = await SalesOrder.findByPk(id, { attributes: ["id", "purchaseOrderId"] });
  if (!so) throw httpError(404, "Sales order not found.");
  const document =
    (await ClientDocument.unscoped().findOne({ where: { salesOrderId: so.id }, attributes: ["id", "fileName", "contentType", "file"] })) ||
    (so.purchaseOrderId
      ? await ClientDocument.unscoped().findOne({ where: { purchaseOrderId: so.purchaseOrderId }, attributes: ["id", "fileName", "contentType", "file"] })
      : null);
  if (!document) throw httpError(404, "No client PO document was uploaded for this sales order.");
  return document;
};

/**
 * New sales order form: the accepted quotation's lines (quoted quantities, rates, GST %), the
 * default header and GST type. 409 when the quotation already has a live sales order.
 * source: PROJECT (quotations.id) | DIRECT (direct_quotations.id)
 */
exports.getQuotationDraft = async (clientId, quotationId, rawSource) => {
  const source = quotationLines.sourceOf(rawSource);
  const { quotation, project } = await quotationLines.loadQuotation(source, quotationId, clientId);
  const live = await liveForQuotation(source, quotation.id);
  if (live) throw httpError(409, `Sales order ${live.soNumber} already exists for this quotation.`);

  const client = await Client.findByPk(clientId);
  if (!client) throw httpError(404, "Client not found.");
  const sourceLines = await quotationLines.linesOf(source, quotation);
  const header = defaultHeader(
    { client, project, deliveryLocation: quotationLines.quotationDeliveryLocation(quotation) },
    await defaultBillType()
  );
  header.remarks = ""; // filled in when saved, from the client PO number / date
  const intraState = await decideIntraState(project?.companyId ?? client.companyId, header.billingGstin, client);
  return {
    quotationSource: source,
    quotation: quotationSummary(quotation),
    project: projectSummary(project),
    // not rounded, so the form's totals match the saved ones exactly
    discountPercent: quotationLines.discountShare(quotation) * 100,
    lines: withQuantities(sourceLines, (line) => line.quotedQuantity),
    clientPo: null,
    header,
    intraState,
  };
};

/** Edit form of a draft: the quotation's lines with this order's quantities (0 = not ordered), its client PO and header. */
exports.getEditDraft = async (id) => {
  const so = await SalesOrder.findByPk(id, { include: [{ association: "poDocument", attributes: ["id", "fileName"] }] });
  if (!so) throw httpError(404, "Sales order not found.");
  if (so.status !== "DRAFT") throw httpError(409, "Only a draft sales order can be edited.");
  const quotationId = quotationIdOf(so);
  if (!quotationId) throw httpError(409, "This sales order is not linked to a quotation. Cancel it and create it again.");

  const { quotation, project } = await quotationLines.loadQuotation(so.quotationSource, quotationId, so.clientId);
  const items = await SalesOrderItem.findAll({ where: { salesOrderId: so.id }, attributes: ["lineType", "quotationItemId", "estimationItemId", "directQuotationItemId", "quantity"] });
  const ordered = new Map(
    items.filter((row) => row.lineType !== "INSTALLATION").map((row) => [quotationLines.lineKeyOf(row), round2(row.quantity)])
  );
  const sourceLines = await quotationLines.linesOf(so.quotationSource, quotation);
  const data = so.toJSON();
  return {
    quotationSource: so.quotationSource,
    quotation: quotationSummary(quotation),
    project: projectSummary(project),
    discountPercent: quotationLines.discountShare(quotation) * 100,
    lines: withQuantities(sourceLines, (line) => ordered.get(line.lineKey) ?? 0),
    clientPo: {
      clientPoNumber: so.clientPoNumber,
      clientPoDate: so.clientPoDate,
      receivedOn: so.receivedOn,
      hasDocument: Boolean(data.poDocument),
      documentName: data.poDocument?.fileName || null,
    },
    header: Object.fromEntries([...HEADER_FIELDS, "billTypeId", "billType"].map((key) => [key, data[key] ?? null])),
    intraState: so.intraState,
    salesOrder: { id: so.id, soNumber: so.soNumber, status: so.status, updatedAt: so.updatedAt },
  };
};

/* ---------------- create / edit ---------------- */

/**
 * body: { clientId, quotationSource?: PROJECT | DIRECT, quotationId (PROJECT) | directQuotationId (DIRECT),
 *         clientPoNumber?, clientPoDate, receivedOn?, items: [{ lineKey, quantity }] (a line not sent keeps the quoted quantity),
 *         soDate, billTypeId?, paymentTerm?, grLrNo?, destination?, billingName, billingAddress, billingGstin?,
 *         contactPerson?, shippingName?, shippingAddress, remarks?, termsAndConditions? }
 * file: the client's PO document (optional).
 */
exports.create = (body, file, userId) =>
  sequelize.transaction(async (transaction) => {
    const source = quotationLines.sourceOf(body.quotationSource);
    const isDirect = source === SOURCE_DIRECT;
    const { quotation, project } = await quotationLines.loadQuotation(
      source,
      isDirect ? body.directQuotationId : body.quotationId,
      body.clientId,
      transaction
    );
    const live = await liveForQuotation(source, quotation.id, transaction);
    if (live) throw httpError(409, `Sales order ${live.soNumber} already exists for this quotation.`);

    const clientId = project ? project.clientId : quotation.clientId;
    const clientPo = readClientPo(body);
    await assertClientPoNumberFree(clientId, clientPo.clientPoNumber, null, transaction);

    const lines = quotationLines.buildLines(await quotationLines.linesOf(source, quotation, transaction), body.items || []);
    const soLines = soLinesOf(lines);
    const client = await Client.findByPk(clientId, { transaction });

    const header = {
      ...defaultHeader({ client: client || {}, project, deliveryLocation: quotationLines.quotationDeliveryLocation(quotation) }, await defaultBillType(transaction)),
      ...readHeader(body),
    };
    await withBillType(header, transaction);
    if (!header.remarks) header.remarks = defaultRemarks({ ...clientPo, quotationCode: quotation.quotationCode });
    const companyId = project?.companyId ?? client?.companyId ?? quotation.companyId ?? null;
    const intraState = await decideIntraState(companyId, header.billingGstin, client, transaction);

    const so = await SalesOrder.create(
      {
        ...header,
        ...clientPo,
        receivedOn: clientPo.receivedOn ?? clientPo.clientPoDate,
        deliveryLocation: header.shippingAddress ? header.shippingAddress.slice(0, 500) : null,
        soNumber: await nextSoNumber(header.soDate, transaction),
        status: "DRAFT",
        companyId,
        clientId,
        projectId: project?.id ?? null,
        purchaseOrderId: null,
        quotationSource: source,
        quotationId: isDirect ? null : quotation.id,
        directQuotationId: isDirect ? quotation.id : null,
        quotationTotal: round2(quotation.grandTotal),
        intraState,
        ...orderTotals(lines, soLines, intraState, quotation),
        createdBy: userId,
        updatedBy: userId,
      },
      { transaction }
    );
    await SalesOrderItem.bulkCreate(soLines.map((line) => ({ ...line, salesOrderId: so.id })), { transaction });
    await clientDocumentService.saveSalesOrderDocument(so, file, userId, transaction);
    await logSalesOrder(so, ACTIVITY_ACTIONS.SO_CREATED, `created against quotation ${quotation.quotationCode}`, userId, transaction, {
      quotationCode: quotation.quotationCode,
      grandTotal: so.grandTotal,
      document: file ? file.originalname : null,
    });
    return so.id;
  });

/**
 * Draft only. Same body as create without the quotation; every field optional. items: lines not sent
 * keep this order's quantity. The lines and totals are made again from the quotation.
 */
exports.update = (id, body, file, userId) =>
  sequelize.transaction(async (transaction) => {
    const so = await SalesOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!so) throw httpError(404, "Sales order not found.");
    if (so.status !== "DRAFT") throw httpError(409, "Only a draft sales order can be edited.");
    const quotationId = quotationIdOf(so);
    if (!quotationId) throw httpError(409, "This sales order is not linked to a quotation. Cancel it and create it again.");

    const clientPo = readClientPo(body, { partial: true });
    if ("clientPoNumber" in clientPo) await assertClientPoNumberFree(so.clientId, clientPo.clientPoNumber, so.id, transaction);
    const header = await withBillType(readHeader(body, { partial: true }), transaction);
    const client = await Client.findByPk(so.clientId, { transaction });
    const billingGstin = "billingGstin" in header ? header.billingGstin : so.billingGstin;
    const intraState = await decideIntraState(so.companyId, billingGstin, client, transaction);

    const changes = { ...header, ...clientPo, intraState, updatedBy: userId };
    if ("shippingAddress" in header && header.shippingAddress) changes.deliveryLocation = header.shippingAddress.slice(0, 500);

    const { quotation } = await quotationLines.loadQuotation(so.quotationSource, quotationId, so.clientId, transaction);
    if (Array.isArray(body.items)) {
      const current = await SalesOrderItem.findAll({ where: { salesOrderId: so.id }, transaction });
      const currentQty = new Map(
        current.filter((row) => row.lineType !== "INSTALLATION").map((row) => [quotationLines.lineKeyOf(row), round2(row.quantity)])
      );
      const sourceLines = await quotationLines.linesOf(so.quotationSource, quotation, transaction);
      // start from this order's quantities (a line not on the order stays at 0), then apply the request
      const lines = quotationLines.buildLines(sourceLines, [
        ...sourceLines.map((line) => ({ lineKey: line.lineKey, quantity: currentQty.get(line.lineKey) ?? 0 })),
        ...body.items,
      ]);
      const soLines = soLinesOf(lines);
      await SalesOrderItem.destroy({ where: { salesOrderId: so.id }, transaction });
      await SalesOrderItem.bulkCreate(soLines.map((line) => ({ ...line, salesOrderId: so.id })), { transaction });
      Object.assign(changes, orderTotals(lines, soLines, intraState, quotation));
    } else {
      const items = await SalesOrderItem.findAll({
        where: { salesOrderId: so.id },
        attributes: ["amount", "gstAmount", "labourAmount", "labourGstAmount"],
        transaction,
      });
      Object.assign(changes, totalsOf(items, intraState, so.discountAmount));
    }

    if ("remarks" in changes && !changes.remarks) {
      changes.remarks = defaultRemarks({
        clientPoNumber: "clientPoNumber" in changes ? changes.clientPoNumber : so.clientPoNumber,
        clientPoDate: changes.clientPoDate || so.clientPoDate,
        quotationCode: quotation.quotationCode,
      });
    }
    await so.update(changes, { transaction });
    // a new file replaces the client's PO document
    await clientDocumentService.saveSalesOrderDocument(so, file, userId, transaction);
    await logSalesOrder(so, ACTIVITY_ACTIONS.SO_UPDATED, "updated", userId, transaction, {
      itemsChanged: Array.isArray(body.items) || null,
      document: file ? file.originalname : null,
    });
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
    if (!so.clientPoDate) throw httpError(409, "Enter the client's PO date before confirming.");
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
      where: { salesOrderId: so.id, status: WorkOrder.OPEN_STATUSES },
      attributes: ["woNumber"],
      transaction,
    });
    if (open.length) {
      throw httpError(409, `Issue or cancel its draft / submitted work orders first (${open.map((wo) => wo.woNumber).join(", ")}).`);
    }
    await so.update({ status: "COMPLETED", completedAt: new Date(), updatedBy: userId }, { transaction });
    await logSalesOrder(so, ACTIVITY_ACTIONS.SO_COMPLETED, "marked completed", userId, transaction);
    return so.id;
  });

// Draft or confirmed, with no live work order. Frees the quotation for a new sales order.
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

/* ---------------- for the quotation screens ---------------- */

const SUMMARY_ATTRIBUTES = ["id", "soNumber", "status", "clientPoNumber", "clientPoDate", "grandTotal", "quotationId", "directQuotationId"];

const summaryOf = (row) => ({
  id: row.id,
  soNumber: row.soNumber,
  status: row.status,
  clientPoNumber: row.clientPoNumber,
  clientPoDate: row.clientPoDate,
  grandTotal: round2(row.grandTotal),
});

/**
 * Live sales order of each quotation: Map quotationId → { id, soNumber, status, clientPoNumber, clientPoDate, grandTotal }.
 * source: PROJECT (quotations.id) | DIRECT (direct_quotations.id)
 */
exports.liveByQuotations = async (source, quotationIds = []) => {
  const ids = [...new Set(quotationIds.filter(Boolean).map(Number))];
  if (!ids.length) return new Map();
  const isDirect = quotationLines.sourceOf(source) === SOURCE_DIRECT;
  const field = isDirect ? "directQuotationId" : "quotationId";
  const rows = await SalesOrder.findAll({ where: { [field]: { [Op.in]: ids }, status: LIVE }, attributes: SUMMARY_ATTRIBUTES });
  return new Map(rows.map((row) => [Number(row[field]), summaryOf(row)]));
};
exports.salesOrderSummary = summaryOf;

exports.financialYear = financialYear;
exports.httpError = httpError;
