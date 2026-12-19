const { Op } = require("sequelize");
const { sequelize, WorkOrder, WorkOrderItem, Contractor, ContractorWorkOrder, ContractorWorkOrderItem } = require("../models");
const { logActivity } = require("./activityLogService");
const { financialYear } = require("./salesOrderService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");

/*
 * Contractor work order: part of an ISSUED work order given to an outside contractor, when the installation
 * company can't finish the installation on time by itself. Any work order line, any quantity up to what is
 * still with the company (work order quantity − quantity on other live contractor work orders). More
 * contractors can be added later.
 *
 *  Header (contractor_work_orders): contractor (contractorId; details read from the contractor master), dates,
 *         payment terms, scope, terms, totals.
 *  Lines  (contractor_work_order_items): quantity, woRate (client installation rate of the work order line),
 *         rate (contractor installation rate), amount = qty × rate, gstRate (default: the work order line's
 *         GST %), gstAmount = amount × GST % / 100, totalAmount = amount + GST.
 *
 *  Status: DRAFT (editable) → SUBMITTED → ISSUED (admin; rejected → back to DRAFT).
 *          CANCELLED from any of these; its quantities go back to the work order.
 *  coNumber: CWO/00001/26-27, one running number per Indian financial year.
 */

const MAX_QUANTITY = 99999999.99;
const MAX_RATE = 999999999;
const QTY_TOLERANCE = 0.005;

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const num = (value) => Number(value) || 0;
const text = (value, max, label) => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") fail(`${label} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) fail(`${label} must be at most ${max} characters.`);
  return trimmed || null;
};
const number = (value, min, max, message) => {
  if (value === undefined || value === null || value === "" || !Number.isFinite(Number(value))) fail(message);
  const n = round2(value);
  if (n < min || n > max) fail(message);
  return n;
};
const date = (value, label) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    fail(`Enter a valid ${label}.`);
  }
  return value;
};

/* ---------------- reads ---------------- */

const ITEMS_INCLUDE = { model: ContractorWorkOrderItem, as: "items", separate: true, order: [["sortOrder", "ASC"], ["id", "ASC"]] };
const CONTRACTOR_ATTRIBUTES = ["id", "contractorCode", "name", "contactPerson", "phone", "email", "gstin", "pan", "addressLine1", "addressLine2", "city", "state", "pincode", "status"];
const READ_INCLUDE = [
  ITEMS_INCLUDE,
  { association: "contractor", attributes: CONTRACTOR_ATTRIBUTES },
  { association: "creator", attributes: ["id", "name"] },
  { association: "approver", attributes: ["id", "name"] },
];

const MONEY_FIELDS = ["subTotal", "gstAmount", "grandTotal"];
const ITEM_NUMBERS = ["quantity", "woRate", "rate", "amount", "gstRate", "gstAmount", "totalAmount"];

const present = (row) => {
  const data = typeof row.toJSON === "function" ? row.toJSON() : row;
  const items = (data.items || []).map((item) => ({
    ...item,
    ...Object.fromEntries(ITEM_NUMBERS.map((key) => [key, num(item[key])])),
  }));
  const gstRates = [...new Set(items.map((item) => item.gstRate))];
  const history = [
    { at: data.createdAt, label: "Created as draft", by: data.creator?.name || "" },
    data.rejectReason && { at: data.updatedAt, label: `Sent back: ${data.rejectReason}`, by: "" },
    data.submittedAt && { at: data.submittedAt, label: "Submitted for approval", by: "" },
    data.approvedAt && { at: data.approvedAt, label: "Approved and issued", by: data.approver?.name || "" },
    data.cancelledAt && { at: data.cancelledAt, label: `Cancelled: ${data.cancelReason || ""}`, by: "" },
  ].filter(Boolean);
  const c = data.contractor || {};

  return {
    id: data.id,
    number: data.coNumber || `CWO/${String(data.id).padStart(5, "0")}`,
    coNumber: data.coNumber,
    workOrderId: data.workOrderId,
    contractorId: data.contractorId,
    status: data.status,
    // from the contractor master
    contractor: {
      id: data.contractorId,
      name: c.name || "",
      contractorCode: c.contractorCode || "",
      address: [c.addressLine1, c.addressLine2, c.city, c.state, c.pincode].filter(Boolean).join(", "),
      gstin: c.gstin || "",
      pan: c.pan || "",
      contactPerson: c.contactPerson || "",
      phone: c.phone || "",
      email: c.email || "",
      status: c.status || "",
    },
    coDate: data.coDate,
    startDate: data.startDate,
    completionDate: data.completionDate,
    // one GST % when every line has the same one
    gstRate: gstRates.length === 1 ? gstRates[0] : null,
    paymentTerms: data.paymentTerms || "",
    scopeOfWork: data.scopeOfWork || "",
    terms: data.terms || "",
    ...Object.fromEntries(MONEY_FIELDS.map((key) => [key, num(data[key])])),
    items,
    rejectReason: data.rejectReason || "",
    cancelReason: data.cancelReason || "",
    submittedAt: data.submittedAt,
    approvedAt: data.approvedAt,
    issuedAt: data.issuedAt,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    history,
  };
};

/** Contractor work orders of a work order, oldest first. */
exports.list = async (workOrderId, transaction) =>
  (await ContractorWorkOrder.findAll({ where: { workOrderId }, include: READ_INCLUDE, order: [["id", "ASC"]], transaction })).map(present);

/** Map workOrderItemId → quantity on live contractor work orders of the work order (optionally leaving one out). */
exports.assigned = async (workOrderId, transaction, exceptId) => {
  const rows = await ContractorWorkOrderItem.findAll({
    attributes: ["workOrderItemId", [sequelize.fn("SUM", sequelize.col("ContractorWorkOrderItem.quantity")), "assigned"]],
    include: [
      {
        model: ContractorWorkOrder,
        as: "contractorWorkOrder",
        attributes: [],
        where: {
          workOrderId,
          status: ContractorWorkOrder.LIVE_STATUSES,
          ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}),
        },
      },
    ],
    group: ["workOrderItemId"],
    raw: true,
    transaction,
  });
  return new Map(rows.map((row) => [Number(row.workOrderItemId), round2(row.assigned)]));
};

/* ---------------- helpers ---------------- */

const lockWorkOrder = async (id, transaction) => {
  const wo = await WorkOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!wo) fail("Work order not found.", 404);
  if (wo.status !== "ISSUED") fail("Only an issued work order can be given to a contractor.", 409);
  return wo;
};

const lockContractorOrder = async (workOrderId, coId, transaction) => {
  const co = await ContractorWorkOrder.findOne({ where: { id: coId, workOrderId }, transaction, lock: transaction.LOCK.UPDATE });
  if (!co) fail("Contractor work order not found.", 404);
  return co;
};

const nextCoNumber = async (coDate, transaction) => {
  const fy = financialYear(coDate);
  const last = await ContractorWorkOrder.findOne({
    where: { coNumber: { [Op.like]: `CWO/%/${fy}` } },
    attributes: ["coNumber"],
    order: [["id", "DESC"]],
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  const lastNo = last ? Number(String(last.coNumber).split("/")[1]) || 0 : 0;
  return `CWO/${String(lastNo + 1).padStart(5, "0")}/${fy}`;
};

const log = (wo, co, action, details, userId, transaction) =>
  logActivity(
    {
      entityType: "project",
      entityId: wo.projectId,
      action,
      details: `Contractor work order ${co.coNumber} (${wo.woNumber}) ${details}`,
      metadata: { workOrderId: wo.id, woNumber: wo.woNumber, contractorWorkOrderId: co.id, coNumber: co.coNumber, contractorId: co.contractorId },
      userId,
    },
    transaction
  );

/**
 * body → header values + lines (checked against the work order's lines and what is still with the company).
 * body: { contractor: { id } | contractorId, coDate, startDate, completionDate, gstRate? (default for every line),
 *         paymentTerms?, scopeOfWork?, terms?, items: [{ workOrderItemId, quantity, rate, gstRate? }] }
 */
const prepare = async (wo, body, existing, transaction) => {
  const contractorId = Number(body.contractor?.id ?? body.contractorId);
  if (!Number.isSafeInteger(contractorId) || contractorId < 1) fail("Select a contractor.");
  const contractor = await Contractor.findByPk(contractorId, { transaction });
  if (!contractor || (contractor.status !== "ACTIVE" && Number(existing?.contractorId) !== contractorId)) fail("Select an active contractor.");

  const coDate = date(body.coDate, "work order date");
  const startDate = date(body.startDate, "start date");
  const completionDate = date(body.completionDate, "completion date");
  if (completionDate < startDate) fail("Completion date can't be before the start date.");
  const defaultGst = body.gstRate === undefined || body.gstRate === null || body.gstRate === "" ? null : number(body.gstRate, 0, 28, "GST % must be between 0 and 28.");

  const lines = new Map((await WorkOrderItem.findAll({ where: { workOrderId: wo.id }, transaction })).map((line) => [Number(line.id), line]));
  const taken = await exports.assigned(wo.id, transaction, existing?.id);
  if (!Array.isArray(body.items) || !body.items.length) fail("Enter the quantity to give for at least one line.");

  const seen = new Set();
  const items = [];
  for (const raw of body.items) {
    const key = Number(raw?.workOrderItemId);
    const line = lines.get(key);
    if (!line) fail("A line is not part of this work order.");
    if (seen.has(key)) fail(`"${line.description}" is selected twice.`);
    seen.add(key);

    const quantity = number(raw.quantity, 0.01, MAX_QUANTITY, `Enter a quantity for "${line.description}".`);
    const free = round2(num(line.quantity) - (taken.get(key) || 0));
    if (quantity > free + QTY_TOLERANCE) fail(`"${line.description}": only ${free} ${line.unit || ""} is still with the company.`);
    const rate = number(raw.rate, 0.01, MAX_RATE, `"${line.description}": enter the contractor rate.`);
    const gstRate = number(raw.gstRate ?? defaultGst ?? line.gstRate, 0, 28, `"${line.description}": GST % must be between 0 and 28.`);
    const amount = round2(quantity * rate);
    if (amount > 999999999999.99) fail(`"${line.description}": the amount is too large.`);
    const gstAmount = round2((amount * gstRate) / 100);

    items.push({
      workOrderItemId: key,
      itemCode: line.itemCode,
      description: line.description,
      hsnSac: line.hsnSac,
      unit: line.unit,
      quantity,
      woRate: round2(line.rate),
      rate,
      amount,
      gstRate,
      gstAmount,
      totalAmount: round2(amount + gstAmount),
      sortOrder: items.length + 1,
    });
  }

  const subTotal = round2(items.reduce((sum, item) => sum + item.amount, 0));
  const gstAmount = round2(items.reduce((sum, item) => sum + item.gstAmount, 0));
  return {
    contractor,
    header: {
      contractorId,
      coDate,
      startDate,
      completionDate,
      paymentTerms: text(body.paymentTerms, 2000, "Payment terms"),
      scopeOfWork: text(body.scopeOfWork, 5000, "Scope of work"),
      terms: text(body.terms, 10000, "Terms"),
      subTotal,
      gstAmount,
      grandTotal: round2(subTotal + gstAmount),
    },
    items,
  };
};

/* ---------------- create / edit (draft) ---------------- */

exports.save = (workOrderId, coId, body, userId) =>
  sequelize.transaction(async (transaction) => {
    const wo = await lockWorkOrder(workOrderId, transaction);
    const existing = coId ? await lockContractorOrder(wo.id, coId, transaction) : null;
    if (existing && existing.status !== "DRAFT") fail("Only a draft contractor work order can be edited.", 409);
    const { contractor, header, items } = await prepare(wo, body || {}, existing, transaction);

    let co = existing;
    if (co) {
      await co.update({ ...header, updatedBy: userId }, { transaction });
      await ContractorWorkOrderItem.destroy({ where: { contractorWorkOrderId: co.id }, transaction });
    } else {
      co = await ContractorWorkOrder.create(
        { ...header, workOrderId: wo.id, coNumber: await nextCoNumber(header.coDate, transaction), status: "DRAFT", createdBy: userId, updatedBy: userId },
        { transaction }
      );
    }
    await ContractorWorkOrderItem.bulkCreate(items.map((item) => ({ ...item, contractorWorkOrderId: co.id })), { transaction });
    await log(wo, co, existing ? ACTIVITY_ACTIONS.CWO_UPDATED : ACTIVITY_ACTIONS.CWO_CREATED, existing ? "updated" : `created for ${contractor.name}`, userId, transaction);
    return wo.id;
  });

/* ---------------- status ---------------- */

const RULES = {
  submit: { from: ["DRAFT"], past: "submitted", activity: "CWO_SUBMITTED", text: "submitted for approval" },
  approve: { from: ["SUBMITTED"], past: "approved", activity: "CWO_APPROVED", text: "approved and issued", admin: true },
  reject: { from: ["SUBMITTED"], past: "sent back", activity: "CWO_REJECTED", text: "sent back", admin: true, reason: true },
  cancel: { from: ["DRAFT", "SUBMITTED", "ISSUED"], past: "cancelled", activity: "CWO_CANCELLED", text: "cancelled", reason: true },
};

exports.action = (workOrderId, coId, action, body, userId, isAdmin) =>
  sequelize.transaction(async (transaction) => {
    const rule = RULES[action];
    if (!rule) fail("Invalid action.");
    if (rule.admin && !isAdmin) fail("Only an admin can approve or reject.", 403);
    const wo = await lockWorkOrder(workOrderId, transaction);
    const co = await lockContractorOrder(wo.id, coId, transaction);
    if (!rule.from.includes(co.status)) fail(`A ${String(co.status).toLowerCase()} contractor work order can't be ${rule.past}.`, 409);
    const reason = text(body?.reason, 500, "Reason");
    if (rule.reason && !reason) fail("Enter the reason.");

    const changes = {
      submit: { status: "SUBMITTED", submittedAt: new Date(), rejectReason: null },
      approve: { status: "ISSUED", approvedAt: new Date(), approvedBy: userId, issuedAt: new Date() },
      reject: { status: "DRAFT", rejectReason: reason, submittedAt: null },
      cancel: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason },
    }[action];
    await co.update({ ...changes, updatedBy: userId }, { transaction });
    await log(wo, co, ACTIVITY_ACTIONS[rule.activity], reason ? `${rule.text}: ${reason}` : rule.text, userId, transaction);
    return wo.id;
  });
