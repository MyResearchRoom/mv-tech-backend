const contractorOrders = require("./contractorWorkOrderService");
const towerProjects = require("./towerProjectService");
const { Op } = require("sequelize");
const {
  sequelize,
  Company,
  Project,
  SalesOrder,
  SalesOrderItem,
  WorkOrder,
  WorkOrderItem,
} = require("../models");
const { logActivity } = require("./activityLogService");
const { financialYear } = require("./salesOrderService");
const clientDocumentService = require("./clientDocumentService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");

// Sales order statuses work orders can be raised from: once confirmed, always (also after it is
// completed). Not from a DRAFT (not final yet) or a CANCELLED one.
const WO_SOURCE_STATUSES = ["CONFIRMED", "COMPLETED"];

/*
 * Work order: the client's installation work order, recorded against a CONFIRMED (or COMPLETED) sales order of a project.
 *  - Lines: the sales order's material lines. Quantity up to what is not on another live work order;
 *    rate and GST % default to the installation rate / GST % stored on the sales order line (from the
 *    approved quotation) and can be changed as per the client's WO. amount = qty × rate, GST = amount × % / 100.
 *  - Material is always sent by the company of the sales order (companyId). Installation is done and billed
 *    by installationCompanyId: the same company, or another company (transferred). A transferred work order
 *    is managed by the installation company, and its project shows in that company's project list too.
 *  - The client's WO document is kept in client_documents (workOrderId).
 *  - After it is issued, part of the work can be given to contractors (contractorWorkOrderService).
 *
 *  Status: DRAFT (editable) → SUBMITTED → ISSUED (approved by an admin; rejected → back to DRAFT).
 *  The flow ends at ISSUED (no amendments).
 *  CANCELLED: from DRAFT / SUBMITTED; its quantities go back to the sales order balance.
 *  woNumber: WO/00001/26-27, one running number for all companies, per Indian financial year.
 */

const MAX_QUANTITY = 99999999.99;
const MAX_RATE = 999999999;
const QTY_TOLERANCE = 0.005;

const httpError = (status, message) => Object.assign(new Error(message), { status });
const textOrNull = (value) => {
  const text = value === undefined || value === null ? "" : String(value).trim();
  return text || null;
};
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const num = (value) => Number(value) || 0;

const inRange = (value, min, max, message) => {
  const n = value === null || value === undefined || value === "" ? 0 : Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw httpError(400, message);
  return round2(n);
};

const nextWoNumber = async (woDate, transaction) => {
  const fy = financialYear(woDate);
  const last = await WorkOrder.findOne({
    where: { woNumber: { [Op.like]: `WO/%/${fy}` } },
    attributes: ["woNumber"],
    order: [["id", "DESC"]],
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  const lastNo = last ? Number(String(last.woNumber).split("/")[1]) || 0 : 0;
  return `WO/${String(lastNo + 1).padStart(5, "0")}/${fy}`;
};

const logWorkOrder = (wo, action, text, userId, transaction, extra = {}) =>
  logActivity(
    {
      entityType: "project",
      entityId: wo.projectId,
      action,
      details: `Work order ${wo.woNumber} ${text}`,
      metadata: { workOrderId: wo.id, woNumber: wo.woNumber, salesOrderId: wo.salesOrderId, projectId: wo.projectId, ...extra },
      userId,
    },
    transaction
  );

const companyName = (company) => company?.companyName || "";

/* ---------------- sales order balance ---------------- */

/** Map salesOrderItemId → quantity on live work orders of the sales order (optionally leaving one out). */
const issuedQtyBySoItem = async (salesOrderId, excludeWorkOrderId, transaction) => {
  const rows = await WorkOrderItem.findAll({
    attributes: ["salesOrderItemId", [sequelize.fn("SUM", sequelize.col("WorkOrderItem.quantity")), "issued"]],
    include: [
      {
        association: "workOrder",
        attributes: [],
        where: {
          salesOrderId,
          status: WorkOrder.LIVE_STATUSES,
          ...(excludeWorkOrderId ? { id: { [Op.ne]: excludeWorkOrderId } } : {}),
        },
      },
    ],
    group: ["salesOrderItemId"],
    raw: true,
    transaction,
  });
  return new Map(rows.map((row) => [Number(row.salesOrderItemId), round2(row.issued)]));
};

/**
 * The sales order's material lines with SO / issued / balance quantities and the installation rate and
 * GST % sold with them (stored on the line; older sales orders: their INSTALLATION line).
 */
const balanceOf = async (salesOrder, excludeWorkOrderId, transaction) => {
  const soItems = await SalesOrderItem.findAll({
    where: { salesOrderId: salesOrder.id, lineType: ["ITEM", "INSTALLATION"] },
    order: [["sortOrder", "ASC"], ["id", "ASC"]],
    transaction,
  });
  const oldInstallation = new Map(
    soItems
      .filter((row) => row.lineType === "INSTALLATION" && row.purchaseOrderItemId)
      .map((row) => [row.purchaseOrderItemId, { rate: round2(row.rate), gstRate: round2(row.gstRate) }])
  );
  const issued = await issuedQtyBySoItem(salesOrder.id, excludeWorkOrderId, transaction);
  return soItems
    .filter((row) => row.lineType === "ITEM")
    .map((item) => {
      const quantity = round2(item.quantity);
      const issuedQty = Math.min(issued.get(item.id) || 0, quantity);
      const old = num(item.labourRate) > 0 ? null : oldInstallation.get(item.purchaseOrderItemId);
      return {
        id: item.id,
        masterListId: item.masterListId,
        itemCode: item.itemCode,
        description: item.description,
        hsnSac: item.hsnSac,
        unit: item.unit,
        quantity,
        issuedQty,
        balanceQty: round2(Math.max(quantity - issuedQty, 0)),
        rate: old ? old.rate : round2(item.labourRate),
        gstRate: old ? old.gstRate : round2(item.labourGstRate),
      };
    });
};

/** Confirmed sales orders of the project with their lines' balances (for the Create / Edit form). */
exports.sources = async (projectId, excludeWorkOrderId) => {
  const project = await Project.findByPk(projectId, { attributes: ["id"] });
  if (!project) throw httpError(404, "Project not found.");
  // one project per tower can have several sales orders: one per accepted (floor-wise) quotation
  const orders = await SalesOrder.findAll({
    where: { projectId, status: WO_SOURCE_STATUSES },
    attributes: ["id", "soNumber", "soDate", "companyId", "clientPoNumber", "clientPoDate", "deliveryLocation", "status", "quotationId"],
    include: [
      {
        association: "quotation",
        attributes: ["id", "quotationCode"],
        include: [{ association: "floors", attributes: ["floorLabel", "sortOrder"], separate: true }],
      },
    ],
    order: [["id", "ASC"]],
  });
  const result = [];
  for (const so of orders) {
    const lines = await balanceOf(so, excludeWorkOrderId);
    const total = lines.reduce((sum, line) => sum + line.quantity, 0);
    const issued = lines.reduce((sum, line) => sum + line.issuedQty, 0);
    result.push({
      id: so.id,
      soNumber: so.soNumber,
      soDate: so.soDate,
      status: so.status, // CONFIRMED or COMPLETED
      companyId: so.companyId,
      clientPoNumber: so.clientPoNumber || "",
      clientPoDate: so.clientPoDate,
      quotationCode: so.quotation?.quotationCode || "",
      floorsText: so.quotation ? towerProjects.floorsText(so.quotation.floors) : "",
      lines,
      issuedPercent: total ? Math.round((issued / total) * 100) : 0,
      openLines: lines.filter((line) => line.balanceQty > 0).length,
    });
  }
  return result;
};

/** Active companies (Installation by). */
exports.companies = async () => {
  const rows = await Company.findAll({ where: { status: "Active" }, attributes: ["id", "companyName"], order: [["companyName", "ASC"]] });
  return rows.map((row) => ({ id: row.id, name: row.companyName }));
};

/* ---------------- form → header + lines ---------------- */

const readInstallationCompany = async (companyId, currentId, transaction) => {
  const company = companyId ? await Company.findByPk(companyId, { attributes: ["id", "companyName", "status"], transaction }) : null;
  if (!company) throw httpError(400, "Select the company responsible for installation.");
  if (company.status !== "Active" && Number(companyId) !== Number(currentId)) {
    throw httpError(400, `${company.companyName} is inactive. Select an active company.`);
  }
  return company;
};

// one client WO number per client among live work orders
const assertClientWoNumberFree = async (clientId, clientWoNumber, exceptId, transaction) => {
  const taken = await WorkOrder.findOne({
    where: {
      clientId,
      clientWoNumber,
      status: WorkOrder.LIVE_STATUSES,
      ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}),
    },
    attributes: ["woNumber"],
    transaction,
  });
  if (taken) throw httpError(409, `Client WO no. ${clientWoNumber} is already recorded on ${taken.woNumber}.`);
};

/** Totals of the header from its lines. */
const headerTotals = (items) => {
  const subTotal = round2(items.reduce((sum, item) => sum + num(item.amount), 0));
  const gstAmount = round2(items.reduce((sum, item) => sum + num(item.gstAmount), 0));
  return { subTotal, gstAmount, grandTotal: round2(subTotal + gstAmount) };
};

const lineFigures = (quantity, rate, gstRate) => {
  const amount = round2(quantity * rate);
  return { rate, amount, gstRate, gstAmount: round2((amount * gstRate) / 100) };
};

const prepare = async (body, salesOrder, current, transaction) => {
  const company = await readInstallationCompany(body.installationCompanyId, current?.installationCompanyId, transaction);

  const header = {
    installationCompanyId: company.id,
    clientWoNumber: textOrNull(body.clientWoNumber),
    clientWoDate: textOrNull(body.clientWoDate),
    woReceivedOn: textOrNull(body.woReceivedOn),
    woDate: textOrNull(body.woDate),
    completionDate: textOrNull(body.completionDate),
    paymentTerms: textOrNull(body.paymentTerms),
    scopeOfWork: textOrNull(body.scopeOfWork),
    remarks: textOrNull(body.remarks),
  };
  if (!header.clientWoNumber) throw httpError(400, "Enter the client's work order number.");
  if (!header.clientWoDate) throw httpError(400, "Enter the client's work order date.");
  if (!header.woDate) throw httpError(400, "Enter the work order date.");
  if (header.woReceivedOn && header.woReceivedOn < header.clientWoDate) throw httpError(400, "WO received on can't be before the client WO date.");
  if (header.completionDate && header.completionDate < header.clientWoDate) throw httpError(400, "Completion date can't be before the client WO date.");
  await assertClientWoNumberFree(salesOrder.clientId, header.clientWoNumber, current?.id, transaction);

  const balance = new Map((await balanceOf(salesOrder, current?.id, transaction)).map((line) => [line.id, line]));
  const seen = new Set();
  const items = [];
  for (const raw of Array.isArray(body.items) ? body.items : []) {
    const line = balance.get(Number(raw?.salesOrderItemId));
    if (!line) throw httpError(400, "A selected line is not a material line of this sales order.");
    if (seen.has(line.id)) throw httpError(400, `"${line.description}" is selected twice.`);
    seen.add(line.id);

    const quantity = Number.isFinite(Number(raw.quantity)) ? round2(raw.quantity) : NaN;
    if (!(quantity > 0) || quantity > MAX_QUANTITY) throw httpError(400, `Enter a quantity for "${line.description}".`);
    if (quantity > line.balanceQty + QTY_TOLERANCE) {
      throw httpError(400, `"${line.description}": only ${line.balanceQty} ${line.unit || ""} is left on the sales order.`);
    }
    const rate = inRange(raw.rate ?? line.rate, 0, MAX_RATE, `"${line.description}": enter the installation rate.`);
    const gstRate = inRange(raw.gstRate ?? line.gstRate, 0, 28, `"${line.description}": GST % must be between 0 and 28.`);

    items.push({
      salesOrderItemId: line.id,
      itemCode: line.itemCode,
      description: line.description,
      hsnSac: line.hsnSac,
      unit: line.unit,
      soQuantity: line.quantity,
      quantity,
      ...lineFigures(quantity, rate, gstRate),
      sortOrder: items.length + 1,
    });
  }
  if (!items.length) throw httpError(400, "Select at least one installation line.");

  return { header: { ...header, ...headerTotals(items) }, items, company };
};

const loadConfirmedSalesOrder = async (salesOrderId, transaction) => {
  const so = await SalesOrder.findByPk(salesOrderId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!so) throw httpError(404, "Sales order not found.");
  // a sales order of a direct quotation has no project (work orders belong to a project)
  if (!so.projectId) throw httpError(409, "Work orders can be raised only for a project's sales order.");
  if (!WO_SOURCE_STATUSES.includes(so.status)) {
    throw httpError(
      409,
      so.status === "DRAFT"
        ? "Confirm the sales order first: work orders can't be raised from a draft sales order."
        : "Work orders can't be raised from a cancelled sales order."
    );
  }
  return so;
};

/* ---------------- reads ---------------- */

const ITEMS_INCLUDE = { association: "items", separate: true, order: [["sortOrder", "ASC"], ["id", "ASC"]] };
const BASE_INCLUDE = [
  { association: "project", attributes: ["id", "code", "name", "location", "companyId"] },
  { association: "client", attributes: ["id", "name", "gstin", "city", "state"] },
  {
    association: "salesOrder",
    attributes: ["id", "soNumber", "status", "clientPoNumber", "clientPoDate"],
    // which quotation / floors the sales order covers (a tower project can have several)
    include: [
      {
        association: "quotation",
        attributes: ["id", "quotationCode"],
        include: [{ association: "floors", attributes: ["floorLabel", "sortOrder"], separate: true }],
      },
    ],
  },
  { association: "company", attributes: ["id", "companyName"] },
  { association: "installationCompany", attributes: ["id", "companyName"] },
  { association: "clientWoDocument", attributes: ["id", "fileName", "contentType", "fileSize"] },
  { association: "creator", attributes: ["id", "name"] },
  { association: "updater", attributes: ["id", "name"] },
  { association: "approver", attributes: ["id", "name"] },
];

const format = (row) => {
  const data = row.toJSON();
  const installationCompanyId = data.installationCompanyId ?? data.companyId;
  const history = [
    { at: data.createdAt, label: `Created from ${data.salesOrder?.soNumber || "sales order"}`, by: data.creator?.name || "" },
    data.rejectReason && { at: data.updatedAt, label: `Sent back to draft: ${data.rejectReason}`, by: "" },
    data.submittedAt && { at: data.submittedAt, label: "Submitted for approval", by: "" },
    data.approvedAt && { at: data.approvedAt, label: "Approved and issued", by: data.approver?.name || "" },
    data.cancelledAt && { at: data.cancelledAt, label: `Cancelled: ${data.cancelReason || ""}`, by: "" },
  ].filter(Boolean);

  const { clientWoDocument, ...rest } = data;
  return {
    ...rest,
    installationCompanyId,
    items: data.items || [],
    soNumber: data.salesOrder?.soNumber || "",
    quotationCode: data.salesOrder?.quotation?.quotationCode || "",
    floorsText: data.salesOrder?.quotation ? towerProjects.floorsText(data.salesOrder.quotation.floors) : "",
    clientPoNumber: data.salesOrder?.clientPoNumber || "",
    projectCode: data.project?.code || "",
    projectName: data.project?.name || "",
    projectLocation: data.project?.location || "",
    clientName: data.client?.name || "",
    companyName: companyName(data.company),
    installationCompanyName: companyName(data.installationCompany) || companyName(data.company),
    // installation by another company than the one of the sales order
    transferred: Boolean(data.companyId && installationCompanyId && Number(installationCompanyId) !== Number(data.companyId)),
    hasClientWoDocument: Boolean(clientWoDocument),
    clientWoDocumentName: clientWoDocument?.fileName || "",
    history,
  };
};

const loadFull = async (id, transaction) => {
  const wo = await WorkOrder.findByPk(id, { include: [ITEMS_INCLUDE, ...BASE_INCLUDE], transaction });
  if (!wo) throw httpError(404, "Work order not found.");
  return { ...format(wo), contractorOrders: await contractorOrders.list(wo.id, transaction) };
};

exports.getById = (id) => loadFull(id);

// ?projectId= &salesOrderId= &status= &companyId=
// companyId: work orders of that company's sales orders, or installed by it (transferred to it)
exports.list = async ({ projectId, salesOrderId, status, companyId } = {}) => {
  const where = {};
  if (projectId) where.projectId = projectId;
  if (salesOrderId) where.salesOrderId = salesOrderId;
  if (status) where.status = status;
  if (companyId) where[Op.or] = [{ companyId }, { installationCompanyId: companyId }];
  const rows = await WorkOrder.findAll({ where, include: [ITEMS_INCLUDE, ...BASE_INCLUDE], order: [["createdAt", "DESC"], ["id", "DESC"]] });
  return Promise.all(rows.map(async row => ({ ...format(row), contractorOrders: await contractorOrders.list(row.id) })));
};

/** The client's WO document of a work order. */
exports.getDocument = async (id) => {
  const wo = await WorkOrder.findByPk(id, { attributes: ["id"] });
  if (!wo) throw httpError(404, "Work order not found.");
  return clientDocumentService.getWorkOrderFile(wo.id);
};

/**
 * Project ids where the company installs on a live work order of another company's sales order
 * (used by the project list). Map projectId → owner company { id, name }.
 */
exports.installationProjects = async (companyId) => {
  const rows = await WorkOrder.findAll({
    where: {
      installationCompanyId: companyId,
      companyId: { [Op.ne]: companyId },
      status: WorkOrder.LIVE_STATUSES,
    },
    attributes: ["projectId"],
    include: [{ association: "company", attributes: ["id", "companyName"] }],
  });
  return new Map(rows.map((row) => [Number(row.projectId), { id: row.company?.id ?? null, name: companyName(row.company) }]));
};

/* ---------------- create / edit ---------------- */

// body: { salesOrderId, installationCompanyId, clientWoNumber, clientWoDate, woReceivedOn?, woDate,
//         completionDate?, paymentTerms?, scopeOfWork?, remarks?,
//         items: [{ salesOrderItemId, quantity, rate, gstRate? }] }   file: the client's WO document (optional)
exports.create = (body, file, userId) =>
  sequelize.transaction(async (transaction) => {
    const so = await loadConfirmedSalesOrder(body.salesOrderId, transaction);
    const { header, items, company } = await prepare(body, so, null, transaction);
    const wo = await WorkOrder.create(
      {
        ...header,
        woNumber: await nextWoNumber(header.woDate, transaction),
        status: "DRAFT",
        companyId: so.companyId,
        clientId: so.clientId,
        projectId: so.projectId,
        salesOrderId: so.id,
        createdBy: userId,
        updatedBy: userId,
      },
      { transaction }
    );
    await WorkOrderItem.bulkCreate(items.map((item) => ({ ...item, workOrderId: wo.id })), { transaction });
    await clientDocumentService.saveWorkOrderDocument(wo, file, userId, transaction);
    const transferred = so.companyId && Number(company.id) !== Number(so.companyId);
    await logWorkOrder(
      wo,
      ACTIVITY_ACTIONS.WO_CREATED,
      `created for client WO ${wo.clientWoNumber} (${so.soNumber})${transferred ? `, installation by ${company.companyName}` : ""}`,
      userId,
      transaction,
      { soNumber: so.soNumber, installationCompanyId: company.id, transferred: Boolean(transferred), document: file ? file.originalname : null }
    );
    return wo.id;
  });

// Everything except the sales order, while DRAFT (a rejected work order is back in DRAFT).
exports.update = (id, body, file, userId) =>
  sequelize.transaction(async (transaction) => {
    const wo = await WorkOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!wo) throw httpError(404, "Work order not found.");
    if (wo.status !== "DRAFT") throw httpError(409, "Only a draft work order can be edited.");
    const so = await loadConfirmedSalesOrder(wo.salesOrderId, transaction);
    const { header, items, company } = await prepare(body, so, wo, transaction);
    const companyChanged = Number(company.id) !== Number(wo.installationCompanyId);
    await wo.update({ ...header, updatedBy: userId }, { transaction });
    await WorkOrderItem.destroy({ where: { workOrderId: wo.id }, transaction });
    await WorkOrderItem.bulkCreate(items.map((item) => ({ ...item, workOrderId: wo.id })), { transaction });
    await clientDocumentService.saveWorkOrderDocument(wo, file, userId, transaction);
    await logWorkOrder(
      wo,
      ACTIVITY_ACTIONS.WO_UPDATED,
      `updated${companyChanged ? `, installation by ${company.companyName}` : ""}`,
      userId,
      transaction,
      { installationCompanyId: company.id, document: file ? file.originalname : null }
    );
    return wo.id;
  });

/* ---------------- status ---------------- */

const lockWorkOrder = async (id, transaction) => {
  const wo = await WorkOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!wo) throw httpError(404, "Work order not found.");
  return wo;
};

const assertStatus = (wo, allowed, action) => {
  if (!allowed.includes(wo.status)) {
    const label = String(wo.status).toLowerCase().replace("_", " ");
    throw httpError(409, `${/^[aeiou]/.test(label) ? "An" : "A"} ${label} work order can't be ${action}.`);
  }
};

const assertSalesOrderConfirmed = async (wo, transaction) => {
  const so = await SalesOrder.findByPk(wo.salesOrderId, { attributes: ["id", "status"], transaction });
  if (!so || !WO_SOURCE_STATUSES.includes(so.status)) throw httpError(409, "The sales order is no longer confirmed (it was cancelled).");
};

const stepAction = (allowed, action, apply, activity, text) => (id, body, userId) =>
  sequelize.transaction(async (transaction) => {
    const wo = await lockWorkOrder(id, transaction);
    assertStatus(wo, allowed, action);
    const changes = await apply(wo, body || {}, userId, transaction);
    await wo.update({ ...changes, updatedBy: userId }, { transaction });
    await logWorkOrder(wo, ACTIVITY_ACTIONS[activity], typeof text === "function" ? text(wo) : text, userId, transaction);
    return wo.id;
  });

// DRAFT → SUBMITTED (for approval)
exports.submit = stepAction(["DRAFT"], "submitted", async (wo, body, userId, transaction) => {
  await assertSalesOrderConfirmed(wo, transaction);
  return { status: "SUBMITTED", submittedAt: new Date(), rejectReason: null };
}, "WO_SUBMITTED", "submitted for approval");

// SUBMITTED → ISSUED (admin). The flow ends here.
exports.approve = stepAction(["SUBMITTED"], "approved", async (wo, body, userId, transaction) => {
  await assertSalesOrderConfirmed(wo, transaction);
  return { status: "ISSUED", approvedAt: new Date(), approvedBy: userId, issuedAt: new Date() };
}, "WO_APPROVED", "approved and issued");

// SUBMITTED → DRAFT with a reason (admin)
exports.reject = stepAction(["SUBMITTED"], "rejected", async (wo, body) => {
  const reason = textOrNull(body.reason);
  if (!reason) throw httpError(400, "Enter the reason for rejecting.");
  return { status: "DRAFT", rejectReason: reason.slice(0, 500), submittedAt: null };
}, "WO_REJECTED", (wo) => `sent back: ${wo.rejectReason}`);

// Before it is issued. Its quantities go back to the sales order.
exports.cancel = stepAction(["DRAFT", "SUBMITTED"], "cancelled", async (wo, body) => {
  const reason = textOrNull(body.reason);
  if (!reason) throw httpError(400, "Enter the reason for cancelling.");
  return { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason.slice(0, 500) };
}, "WO_CANCELLED", (wo) => `cancelled: ${wo.cancelReason}`);
