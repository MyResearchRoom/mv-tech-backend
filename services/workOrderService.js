const { Op } = require("sequelize");
const { sequelize, Project, SalesOrder, SalesOrderItem, WorkOrder, WorkOrderItem } = require("../models");
const { logActivity } = require("./activityLogService");
const { financialYear } = require("./salesOrderService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");

/*
 * Work order: installation work of a project, against a CONFIRMED sales order of that project.
 *  issuedToType
 *    INTERNAL                   our own installation team: quantities and schedule, no rates
 *    INSTALLATION_CONTRACTOR    another company installs; we supply all material
 *    SUPPLY_INSTALL_CONTRACTOR  another company installs and supplies the lines marked materialBy = CONTRACTOR
 *  - Lines are the sales order's material (ITEM) lines. A line's quantity on all live work orders
 *    (not cancelled) can't be more than its sales order quantity.
 *  - Contractor rates are the rates agreed with the contractor (never the client's prices):
 *    rate = installRate (+ supplyRate when the contractor supplies the material).
 *  - Status: DRAFT (editable) → ISSUED → IN_PROGRESS (progress updates) → COMPLETED → CLOSED,
 *    or CANCELLED from DRAFT / ISSUED (its quantities go back to the sales order balance).
 *  woNumber: WO/00001/26-27, a running number per Indian financial year of the work order date.
 */

const LIVE = WorkOrder.LIVE_STATUSES;
const CONTRACTOR_TYPES = ["INSTALLATION_CONTRACTOR", "SUPPLY_INSTALL_CONTRACTOR"];
const MAX_QUANTITY = 99999999.99;
const NEXT_STEP = {
  issue: { from: "DRAFT", to: "ISSUED", stamp: "issuedAt", action: "WO_ISSUED", text: "issued" },
  start: { from: "ISSUED", to: "IN_PROGRESS", stamp: "startedAt", action: "WO_STARTED", text: "started" },
  complete: { from: "IN_PROGRESS", to: "COMPLETED", stamp: "completedAt", action: "WO_COMPLETED", text: "completed" },
  close: { from: "COMPLETED", to: "CLOSED", stamp: "closedAt", action: "WO_CLOSED", text: "closed" },
};

const httpError = (status, message) => Object.assign(new Error(message), { status });
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const textOrNull = (value) => {
  const text = value === undefined || value === null ? "" : String(value).trim();
  return text || null;
};
const isContractor = (type) => CONTRACTOR_TYPES.includes(type);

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
          status: LIVE,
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

/** The sales order's material lines with issued and balance quantities. */
const balanceOf = async (salesOrder, excludeWorkOrderId, transaction) => {
  const items = await SalesOrderItem.findAll({
    where: { salesOrderId: salesOrder.id, lineType: "ITEM" },
    order: [["sortOrder", "ASC"], ["id", "ASC"]],
    transaction,
  });
  const issued = await issuedQtyBySoItem(salesOrder.id, excludeWorkOrderId, transaction);
  return items.map((item) => {
    const quantity = round2(item.quantity);
    const issuedQty = Math.min(issued.get(item.id) || 0, quantity);
    return {
      id: item.id,
      itemCode: item.itemCode,
      description: item.description,
      hsnSac: item.hsnSac,
      unit: item.unit,
      quantity,
      issuedQty,
      balanceQty: round2(Math.max(quantity - issuedQty, 0)),
    };
  });
};

/**
 * Confirmed sales orders of the project with their lines' balances (for the Create / Edit form).
 * excludeWorkOrderId: the work order being edited (its own quantities count as available).
 */
exports.sources = async (projectId, excludeWorkOrderId) => {
  const project = await Project.findByPk(projectId, { attributes: ["id"] });
  if (!project) throw httpError(404, "Project not found.");
  const orders = await SalesOrder.findAll({
    where: { projectId, status: "CONFIRMED" },
    attributes: ["id", "soNumber", "soDate", "purchaseOrderId", "status"],
    include: [{ association: "purchaseOrder", attributes: ["id", "poCode", "clientPoNumber"] }],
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
      poCode: so.purchaseOrder?.poCode || "",
      clientPoNumber: so.purchaseOrder?.clientPoNumber || "",
      lines,
      issuedPercent: total ? Math.round((issued / total) * 100) : 0,
      openLines: lines.filter((line) => line.balanceQty > 0).length,
    });
  }
  return result;
};

/* ---------------- form → header + lines ---------------- */

const PARTY = {
  INTERNAL: ["teamName", "supervisorName", "supervisorPhone"],
  CONTRACTOR: ["contractorName", "contractorAddress", "contactPerson", "contractorPhone", "contractorEmail", "contractorGstin", "contractorPan"],
};
const COMMON = ["woDate", "startDate", "completionDate", "workLocation", "siteContactName", "siteContactPhone", "scopeOfWork", "terms"];
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;

const prepare = async (body, salesOrder, excludeWorkOrderId, transaction) => {
  const type = body.issuedToType;
  if (!WorkOrder.ISSUED_TO_TYPES.includes(type)) throw httpError(400, "Select who the work order is issued to.");
  const contractor = isContractor(type);

  const header = { issuedToType: type };
  [...COMMON, ...PARTY.INTERNAL, ...PARTY.CONTRACTOR].forEach((key) => {
    header[key] = textOrNull(body[key]);
  });
  // the other party's fields are cleared
  (contractor ? PARTY.INTERNAL : PARTY.CONTRACTOR).forEach((key) => {
    header[key] = null;
  });
  if (contractor) {
    if (!header.contractorName) throw httpError(400, "Enter the contractor's company name.");
    if (header.contractorGstin) header.contractorGstin = header.contractorGstin.toUpperCase();
    if (header.contractorPan) header.contractorPan = header.contractorPan.toUpperCase();
    if (header.contractorGstin && !GSTIN_RE.test(header.contractorGstin)) throw httpError(400, "Enter a valid 15-character contractor GSTIN.");
    if (header.contractorPan && !PAN_RE.test(header.contractorPan)) throw httpError(400, "Enter a valid 10-character PAN.");
  } else if (!header.teamName) {
    throw httpError(400, "Enter the installation team name.");
  }
  if (!header.woDate) throw httpError(400, "Enter the work order date.");
  if (!header.startDate || !header.completionDate) throw httpError(400, "Enter the start and completion dates.");
  if (header.completionDate < header.startDate) throw httpError(400, "Completion date can't be before the start date.");
  if (!header.workLocation) throw httpError(400, "Enter the work location (tower / floors / area).");

  header.gstRate = contractor ? round2(body.gstRate || 0) : 0;
  header.retentionPercent = contractor ? round2(body.retentionPercent || 0) : 0;
  if (header.gstRate < 0 || header.gstRate > 28) throw httpError(400, "GST % must be between 0 and 28.");
  if (header.retentionPercent < 0 || header.retentionPercent > 20) throw httpError(400, "Retention % must be between 0 and 20.");
  header.paymentTerms = contractor ? textOrNull(body.paymentTerms) : null;
  header.penaltyClause = contractor ? textOrNull(body.penaltyClause) : null;

  const balance = new Map((await balanceOf(salesOrder, excludeWorkOrderId, transaction)).map((line) => [line.id, line]));
  const seen = new Set();
  const items = [];
  for (const raw of Array.isArray(body.items) ? body.items : []) {
    const line = balance.get(Number(raw?.salesOrderItemId));
    if (!line) throw httpError(400, "A selected line is not a material line of this sales order.");
    if (seen.has(line.id)) throw httpError(400, `"${line.description}" is selected twice.`);
    seen.add(line.id);

    const quantity = round2(raw.quantity);
    if (!(quantity > 0) || quantity > MAX_QUANTITY) throw httpError(400, `Enter a quantity for "${line.description}".`);
    if (quantity > line.balanceQty) throw httpError(400, `"${line.description}": only ${line.balanceQty} ${line.unit || ""} is left to issue.`);

    const materialBy = type === "SUPPLY_INSTALL_CONTRACTOR" && raw.materialBy === "CONTRACTOR" ? "CONTRACTOR" : "COMPANY";
    const installRate = contractor ? round2(raw.installRate || 0) : 0;
    const supplyRate = materialBy === "CONTRACTOR" ? round2(raw.supplyRate || 0) : 0;
    if (contractor && !(installRate > 0)) throw httpError(400, `Enter the installation rate for "${line.description}".`);
    if (materialBy === "CONTRACTOR" && !(supplyRate > 0)) throw httpError(400, `Enter the supply rate for "${line.description}".`);

    const rate = round2(installRate + supplyRate);
    items.push({
      salesOrderItemId: line.id,
      itemCode: line.itemCode,
      description: line.description,
      hsnSac: line.hsnSac,
      unit: line.unit,
      soQuantity: line.quantity,
      quantity,
      executedQty: 0,
      materialBy,
      installRate,
      supplyRate,
      rate,
      amount: round2(quantity * rate),
      sortOrder: items.length + 1,
    });
  }
  if (!items.length) throw httpError(400, "Select at least one line.");

  const subTotal = round2(items.reduce((sum, item) => sum + item.amount, 0));
  const gstAmount = round2((subTotal * header.gstRate) / 100);
  return {
    header: {
      ...header,
      subTotal,
      gstAmount,
      grandTotal: round2(subTotal + gstAmount),
      retentionAmount: round2((subTotal * header.retentionPercent) / 100),
    },
    items,
  };
};

const loadConfirmedSalesOrder = async (salesOrderId, transaction) => {
  const so = await SalesOrder.findByPk(salesOrderId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!so) throw httpError(404, "Sales order not found.");
  // a sales order of a direct-quotation PO has no project (work orders belong to a project)
  if (!so.projectId) throw httpError(409, "Work orders can be raised only for a project's sales order.");
  if (so.status !== "CONFIRMED") throw httpError(409, "Work orders can be raised only from a confirmed sales order.");
  return so;
};

/* ---------------- reads ---------------- */

const DETAIL_INCLUDE = [
  { association: "items", separate: true, order: [["sortOrder", "ASC"], ["id", "ASC"]] },
  { association: "project", attributes: ["id", "code", "name", "location"] },
  { association: "salesOrder", attributes: ["id", "soNumber", "status"] },
  { association: "creator", attributes: ["id", "name"] },
  { association: "updater", attributes: ["id", "name"] },
];

const format = (row) => {
  const data = row.toJSON();
  const items = data.items || [];
  const total = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const done = items.reduce((sum, item) => sum + Math.min(Number(item.executedQty || 0), Number(item.quantity || 0)), 0);
  const history = [
    { at: data.createdAt, label: `Created from ${data.salesOrder?.soNumber || "sales order"}`, by: data.creator?.name || "" },
    data.issuedAt && { at: data.issuedAt, label: "Issued", by: "" },
    data.startedAt && { at: data.startedAt, label: "Work started", by: "" },
    data.completedAt && { at: data.completedAt, label: "Completed", by: "" },
    data.closedAt && { at: data.closedAt, label: "Closed", by: "" },
    data.cancelledAt && { at: data.cancelledAt, label: `Cancelled: ${data.cancelReason || ""}`, by: "" },
  ].filter(Boolean);
  return {
    ...data,
    soNumber: data.salesOrder?.soNumber || "",
    projectCode: data.project?.code || "",
    projectName: data.project?.name || "",
    progress: total ? Math.round((done / total) * 100) : 0,
    history,
  };
};

exports.getById = async (id) => {
  const wo = await WorkOrder.findByPk(id, { include: DETAIL_INCLUDE });
  if (!wo) throw httpError(404, "Work order not found.");
  return format(wo);
};

// ?projectId= &salesOrderId= &status=  (items included for the progress column)
exports.list = async ({ projectId, salesOrderId, status } = {}) => {
  const where = {};
  if (projectId) where.projectId = projectId;
  if (salesOrderId) where.salesOrderId = salesOrderId;
  if (status) where.status = status;
  const rows = await WorkOrder.findAll({ where, include: DETAIL_INCLUDE, order: [["createdAt", "DESC"], ["id", "DESC"]] });
  return rows.map(format);
};

/* ---------------- create / edit ---------------- */

// body: { salesOrderId, issuedToType, woDate, startDate, completionDate, workLocation, ..., items: [{ salesOrderItemId,
//         quantity, installRate?, supplyRate?, materialBy? }] }
exports.create = (body, userId) =>
  sequelize.transaction(async (transaction) => {
    const so = await loadConfirmedSalesOrder(body.salesOrderId, transaction);
    const { header, items } = await prepare(body, so, null, transaction);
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
    await logWorkOrder(wo, ACTIVITY_ACTIONS.WO_CREATED, `created for ${wo.contractorName || wo.teamName} (${so.soNumber})`, userId, transaction, {
      soNumber: so.soNumber,
      issuedToType: wo.issuedToType,
    });
    return wo.id;
  });

// Everything except the sales order, while DRAFT.
exports.update = (id, body, userId) =>
  sequelize.transaction(async (transaction) => {
    const wo = await WorkOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!wo) throw httpError(404, "Work order not found.");
    if (wo.status !== "DRAFT") throw httpError(409, "Only a draft work order can be edited.");
    const so = await loadConfirmedSalesOrder(wo.salesOrderId, transaction);
    const { header, items } = await prepare(body, so, wo.id, transaction);
    // woNumber stays as created
    await wo.update({ ...header, updatedBy: userId }, { transaction });
    await WorkOrderItem.destroy({ where: { workOrderId: wo.id }, transaction });
    await WorkOrderItem.bulkCreate(items.map((item) => ({ ...item, workOrderId: wo.id })), { transaction });
    await logWorkOrder(wo, ACTIVITY_ACTIONS.WO_UPDATED, "updated", userId, transaction);
    return wo.id;
  });

/* ---------------- status ---------------- */

const lockWorkOrder = async (id, transaction) => {
  const wo = await WorkOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!wo) throw httpError(404, "Work order not found.");
  return wo;
};

// step: issue | start | complete | close
exports.advance = (id, step, userId) =>
  sequelize.transaction(async (transaction) => {
    const rule = NEXT_STEP[step];
    if (!rule) throw httpError(400, "Unknown step.");
    const wo = await lockWorkOrder(id, transaction);
    if (wo.status !== rule.from) {
      throw httpError(409, `Only a ${rule.from.toLowerCase().replace("_", " ")} work order can be ${rule.text}.`);
    }
    if (step === "issue") {
      const so = await SalesOrder.findByPk(wo.salesOrderId, { attributes: ["id", "status"], transaction });
      if (!so || so.status !== "CONFIRMED") throw httpError(409, "The sales order is no longer confirmed, so this work order can't be issued.");
    }
    if (step === "complete") {
      // completing means all the issued quantity is done
      await WorkOrderItem.update({ executedQty: sequelize.col("quantity") }, { where: { workOrderId: wo.id }, transaction });
    }
    await wo.update({ status: rule.to, [rule.stamp]: new Date(), updatedBy: userId }, { transaction });
    await logWorkOrder(wo, ACTIVITY_ACTIONS[rule.action], rule.text, userId, transaction);
    return wo.id;
  });

// items: [{ id, executedQty }], note?  — while IN_PROGRESS
exports.updateProgress = (id, body, userId) =>
  sequelize.transaction(async (transaction) => {
    const wo = await lockWorkOrder(id, transaction);
    if (wo.status !== "IN_PROGRESS") throw httpError(409, "Progress can be updated only while the work is in progress.");
    const items = await WorkOrderItem.findAll({ where: { workOrderId: wo.id }, transaction });
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const raw of Array.isArray(body.items) ? body.items : []) {
      const item = byId.get(Number(raw?.id));
      if (!item) throw httpError(400, "A line is not part of this work order.");
      const qty = round2(raw.executedQty);
      if (!Number.isFinite(qty) || qty < 0 || qty > Number(item.quantity)) {
        throw httpError(400, `"${item.description}": executed quantity must be between 0 and ${round2(item.quantity)}.`);
      }
      await item.update({ executedQty: qty }, { transaction });
    }
    const note = textOrNull(body.note);
    await wo.update({ ...(note ? { progressNote: note.slice(0, 500) } : {}), updatedBy: userId }, { transaction });
    await logWorkOrder(wo, ACTIVITY_ACTIONS.WO_PROGRESS_UPDATED, `progress updated${note ? `: ${note}` : ""}`, userId, transaction);
    return wo.id;
  });

// Draft or issued (work not started). Its quantities go back to the sales order balance.
exports.cancel = (id, reason, userId) =>
  sequelize.transaction(async (transaction) => {
    const wo = await lockWorkOrder(id, transaction);
    if (!["DRAFT", "ISSUED"].includes(wo.status)) {
      throw httpError(409, "Work has started, so this work order can't be cancelled. Complete and close it instead.");
    }
    const text = textOrNull(reason);
    if (!text) throw httpError(400, "Enter the reason for cancelling.");
    await wo.update({ status: "CANCELLED", cancelledAt: new Date(), cancelReason: text.slice(0, 500), updatedBy: userId }, { transaction });
    await logWorkOrder(wo, ACTIVITY_ACTIONS.WO_CANCELLED, `cancelled: ${text}`, userId, transaction, { reason: text });
    return wo.id;
  });

exports.httpError = httpError;
