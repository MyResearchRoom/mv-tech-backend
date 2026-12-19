// Quotations: one tower, based on one APPROVED estimation (BOQ) version.
//
//   DRAFT ──send──► SENT ──accept──► ACCEPTED (final: locked, no edit / revise / cancel)
//     │               ├──reject──► REJECTED ──edit / revise──► next revision (DRAFT)
//     │               ├──edit / revise──► next revision (DRAFT), this one -> SUPERSEDED
//     │               └──validUntil passed──► EXPIRED ──edit / revise──► next revision
//     └── edit in place / cancel / delete
//
// Each revision keeps its own BOQ lines (quotation_items), copied from the estimation;
// quantity, unit price and labour charge can be changed per revision.
// Editing a quotation that is no longer a draft saves the changes as the next revision.
// Only the latest revision of a quotation can be edited, sent, accepted, rejected or cancelled.
// Floors: a quotation covers selected floors of its tower (floorIds; none / all = every floor).
// Its ITEM quantities are the estimation's room / floor quantities on those floors. A floor can
// be in only one open (DRAFT / SENT) or ACCEPTED quotation, so a tower can be quoted in parts
// (e.g. floors 1-6 now, 7-10 later); each accepted quotation is final and locked, and becomes
// its own project on conversion (services/quotationFloorService.js).
// Amounts are calculated here from the lines, never taken from the request.

const { Op, QueryTypes } = require("sequelize");
const {
  sequelize,
  Quotation,
  QuotationPaymentTerm,
  QuotationScope,
  QuotationTerm,
  QuotationItem,
  QuotationFloor,
  ProspectEstimation,
  ProspectEstimationItem,
  ProspectTower,
  Prospect,
  MasterDropdownValue,
  User,
} = require("../models");
const { validateQueryParams } = require("../utils/validateQueryParams");
const { MASTER_TYPE_CODES, ACTIVITY_ACTIONS } = require("../utils/constants");
const { logActivity } = require("../services/activityLogService");
const towerProjects = require("../services/towerProjectService");
const {
  FloorError,
  resolveFloorSelection,
  currentFloorSelection,
  sameFloors,
  ensureFloorsFree,
  replaceFloors,
  quantitiesOnFloors,
  estimationFloors,
} = require("../services/quotationFloorService");

const QUOTATION_PREFIX = "QT";
const OPEN_STATUSES = ["DRAFT", "SENT"];
// ACCEPTED is final: it can't be revised
const REVISABLE_STATUSES = ["SENT", "REJECTED", "EXPIRED", "CANCELLED"];
// a source in these statuses is replaced by its next revision
const SUPERSEDED_BY_REVISION = ["SENT"];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sendError = (res, error, fallbackMessage, logLabel) => {
  if (error instanceof HttpError || error instanceof FloorError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({
      success: false,
      message: "A quotation with this number already exists. Please try again.",
    });
  }
  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(400).json({ success: false, message: "A linked record was not found." });
  }
  console.error(`${logLabel}:`, error);
  return res.status(500).json({ success: false, message: fallbackMessage });
};

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

// local date as YYYY-MM-DD
const toISODate = (date = new Date()) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};
const addDays = (isoDate, days) => {
  const date = new Date(`${isoDate}T00:00:00`);
  date.setDate(date.getDate() + days);
  return toISODate(date);
};
const daysBetween = (from, to) =>
  Math.round((new Date(`${to}T00:00:00`) - new Date(`${from}T00:00:00`)) / 86400000);

const uniqueIds = (ids) => [...new Set((Array.isArray(ids) ? ids : []).map(Number))];
const intOrNull = (value) => (value === undefined || value === null || value === "" ? null : Number(value));
const textOrNull = (value) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text || null;
};

// Runs work(transaction) and commits; retries when two users got the same quotation number.
const runInTransaction = async (work, attempts = 3) => {
  for (let attempt = 1; ; attempt += 1) {
    const transaction = await sequelize.transaction();
    try {
      const result = await work(transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      if (error.name === "SequelizeUniqueConstraintError" && attempt < attempts) continue;
      throw error;
    }
  }
};

// Request body (validated by quotationValidation) -> clean values
const readQuotationInput = (body = {}) => {
  const delivery = body.delivery && typeof body.delivery === "object" ? body.delivery : {};

  return {
    title: String(body.title || "").trim(),
    quotationDate: body.quotationDate,
    validUntil: body.validUntil,
    // undefined = keep the current remarks on edit
    remarks: body.remarks === undefined ? undefined : textOrNull(body.remarks),
    delivery: {
      deliveryPeriodValue: intOrNull(delivery.deliveryPeriodValue),
      deliveryPeriodUnit: delivery.deliveryPeriodUnit || null,
      deliveryLocation: textOrNull(delivery.deliveryLocation),
      mobilisationDays: intOrNull(delivery.mobilisationDays),
      executionPeriodValue: intOrNull(delivery.executionPeriodValue),
      executionPeriodUnit: delivery.executionPeriodUnit || null,
      warrantyMonths: intOrNull(delivery.warrantyMonths) ?? 0,
      // the name (warrantyStartsFrom) is filled from the option by resolveWarrantyStart
      warrantyStartsFromId: intOrNull(delivery.warrantyStartsFromId),
      defectLiabilityMonths: intOrNull(delivery.defectLiabilityMonths) ?? 0,
    },
    paymentTerms: (body.paymentTerms || []).map((term) => ({
      milestoneName: String(term.milestoneName || "").trim(),
      percent: round2(term.percent),
    })),
    scopeInclusionIds: uniqueIds(body.scopeInclusionIds),
    scopeExclusionIds: uniqueIds(body.scopeExclusionIds),
    terms: (body.termsAndConditions || []).map((term) => String(term || "").trim()).filter(Boolean),
    // changed BOQ lines: [{ estimationItemId, quantity?, unitPrice?, labourInstallationCharge? }]
    items: Array.isArray(body.items) ? body.items : [],
    // floors of the tower to quote; undefined = keep the current floors (edit) / every floor (create)
    floorIds: Array.isArray(body.floorIds) ? uniqueIds(body.floorIds) : undefined,
  };
};

// Rules that need more than one field
const checkQuotationInput = (input) => {
  if (input.validUntil < input.quotationDate) {
    throw new HttpError(400, "Valid until must be on or after the quotation date.");
  }

  const total = round2(input.paymentTerms.reduce((sum, term) => sum + term.percent, 0));
  if (total !== 100) {
    throw new HttpError(400, `Payment milestones add up to ${total}%. They must total 100%.`);
  }

  const { delivery } = input;
  if (delivery.deliveryPeriodValue !== null && !delivery.deliveryPeriodUnit) {
    throw new HttpError(400, "Select the delivery period unit.");
  }
  if (delivery.executionPeriodValue !== null && !delivery.executionPeriodUnit) {
    throw new HttpError(400, "Select the execution period unit.");
  }
};

// The estimation must exist, belong to the tower / prospect and be APPROVED
const getApprovedEstimation = async (estimationId, { prospectId, towerId }, transaction) => {
  const estimation = await ProspectEstimation.findByPk(estimationId, { transaction });

  if (!estimation) throw new HttpError(404, "Reference BOQ (estimation) not found.");
  if (estimation.towerId !== towerId) {
    throw new HttpError(400, "The selected BOQ belongs to another tower.");
  }
  if (prospectId && estimation.prospectId !== prospectId) {
    throw new HttpError(400, "The selected BOQ belongs to another prospect.");
  }
  if (estimation.status !== "APPROVED") {
    throw new HttpError(
      400,
      `${estimation.estimationCode} is ${estimation.status.toLowerCase()}. Only an approved BOQ can be quoted.`
    );
  }
  return estimation;
};

/* ---------------- BOQ lines of a quotation ---------------- */

// same formula as the estimation (labour & installation carries its own GST %)
const calculateLine = ({ quantity, unitPrice, gstRate, labourInstallationCharge, labourInstallationGstPercent }) => {
  const taxableAmount = round2(Number(quantity) * Number(unitPrice));
  const gstAmount = round2((taxableAmount * Number(gstRate)) / 100);
  const labourInstallationAmount = round2(Number(quantity) * Number(labourInstallationCharge || 0));
  const labourInstallationGstAmount = round2(
    (labourInstallationAmount * Number(labourInstallationGstPercent || 0)) / 100
  );
  return {
    taxableAmount,
    gstAmount,
    labourInstallationAmount,
    labourInstallationGstAmount,
    totalPrice: round2(taxableAmount + gstAmount + labourInstallationAmount + labourInstallationGstAmount),
  };
};

const LINE_FIELDS = [
  "lineType", "masterListId", "itemCode", "name", "brand", "modelNumber", "hsnCode", "unit",
];

const toLine = (row, estimationItemId) => ({
  estimationItemId,
  ...Object.fromEntries(LINE_FIELDS.map((key) => [key, row[key] ?? null])),
  quantity: round2(row.quantity),
  unitPrice: round2(row.unitPrice),
  gstRate: round2(row.gstRate),
  labourInstallationCharge: row.lineType === "ITEM" ? round2(row.labourInstallationCharge) : 0,
  labourInstallationGstPercent: row.lineType === "ITEM" ? round2(row.labourInstallationGstPercent || 0) : 0,
});

// Lines of the estimation (items first, then other charges). For some floors only, an ITEM's
// quantity is its room / floor quantity on those floors; other charges stay as in the BOQ.
const linesFromEstimation = async (estimationId, selection, transaction) => {
  const rows = await ProspectEstimationItem.findAll({
    where: { estimationId },
    order: [["lineType", "ASC"], ["name", "ASC"], ["id", "ASC"]],
    transaction,
  });
  const lines = rows.map((row) => toLine(row, row.id));
  if (!selection || selection.allFloors) return lines;

  const onFloors = await quantitiesOnFloors(estimationId, selection.floorIds, transaction);
  return lines.map((line) =>
    line.lineType === "ITEM" ? { ...line, quantity: round2(onFloors.get(line.masterListId) || 0) } : line
  );
};

// Floor-wise quotations leave out the items that are not on their floors
const withoutEmptyItems = (lines, selection) =>
  selection.allFloors ? lines : lines.filter((line) => line.lineType !== "ITEM" || Number(line.quantity) > 0);

const linesFromQuotation = async (quotationId, transaction) => {
  const rows = await QuotationItem.findAll({
    where: { quotationId },
    order: [["sortOrder", "ASC"], ["id", "ASC"]],
    transaction,
  });
  return rows.map((row) => toLine(row, row.estimationItemId));
};

// Starting lines: the quotation's own lines when it keeps the same BOQ and floors, else the BOQ's
// lines for the selected floors. With the same BOQ but other floors, the quantities follow the new
// floors and the quotation's own rates / labour charges (and other charges) are kept.
// (A quotation made before quotation_items existed has no lines: it uses the BOQ's.)
const baseLines = async (quotation, estimation, selection, currentSelection, transaction) => {
  const fresh = () => linesFromEstimation(estimation.id, selection, transaction);
  if (!quotation || quotation.estimationId !== estimation.id) return fresh();

  const own = await linesFromQuotation(quotation.id, transaction);
  if (!own.length) return fresh();
  if (currentSelection && sameFloors(selection, currentSelection)) return own;

  const ownById = new Map(own.map((line) => [Number(line.estimationItemId), line]));
  return (await fresh()).map((line) => {
    const saved = ownById.get(Number(line.estimationItemId));
    if (!saved) return line;
    return {
      ...line,
      unitPrice: saved.unitPrice,
      labourInstallationCharge: saved.labourInstallationCharge,
      ...(line.lineType === "OTHER_CHARGE" ? { quantity: saved.quantity } : {}),
    };
  });
};

// Applies the changed quantity / unit price / labour charge, matched by estimationItemId.
// Name, GST rate etc. always stay as in the BOQ.
const applyLineChanges = (lines, changes) => {
  if (!changes.length) return lines;
  const byId = new Map(changes.map((change) => [Number(change.estimationItemId), change]));
  return lines.map((line) => {
    const change = byId.get(Number(line.estimationItemId));
    if (!change) return line;
    const pick = (key) => {
      const value = change[key];
      return value === undefined || value === null || value === "" ? line[key] : round2(value);
    };
    return {
      ...line,
      quantity: pick("quantity"),
      unitPrice: pick("unitPrice"),
      labourInstallationCharge: line.lineType === "ITEM" ? pick("labourInstallationCharge") : 0,
    };
  });
};

const replaceLines = async (quotationId, lines, transaction) => {
  await QuotationItem.destroy({ where: { quotationId }, transaction });
  if (!lines.length) return;
  await QuotationItem.bulkCreate(
    lines.map((line, index) => ({ ...line, ...calculateLine(line), quotationId, sortOrder: index + 1 })),
    { transaction }
  );
};

// Amount fields: totals of the quotation's lines; estimationTotal is the BOQ value for reference
const snapshotFromLines = (estimation, lines, discountAmount = 0) => {
  const totals = lines.reduce(
    (sum, line) => {
      const values = calculateLine(line);
      return {
        subTotal: sum.subTotal + values.taxableAmount,
        gstTotal: sum.gstTotal + values.gstAmount + values.labourInstallationGstAmount,
        labourTotal: sum.labourTotal + values.labourInstallationAmount,
        total: sum.total + values.totalPrice,
      };
    },
    { subTotal: 0, gstTotal: 0, labourTotal: 0, total: 0 }
  );
  const discount = round2(discountAmount);
  return {
    estimationId: estimation.id,
    estimationCode: estimation.estimationCode,
    estimationVersion: estimation.version,
    estimationTotal: round2(estimation.grandTotal),
    subTotal: round2(totals.subTotal),
    gstTotal: round2(totals.gstTotal),
    labourTotal: round2(totals.labourTotal),
    discountAmount: discount,
    grandTotal: round2(totals.total - discount),
  };
};

// Milestone amounts; the last one takes the rounding difference so they sum to grandTotal
const buildPaymentRows = (quotationId, grandTotal, paymentTerms) => {
  let allocated = 0;
  return paymentTerms.map((term, index) => {
    const isLast = index === paymentTerms.length - 1;
    const amount = isLast
      ? round2(grandTotal - allocated)
      : round2((grandTotal * Number(term.percent)) / 100);
    allocated = round2(allocated + amount);
    return {
      quotationId,
      milestoneName: term.milestoneName,
      percent: round2(term.percent),
      amount,
      sortOrder: index + 1,
    };
  });
};

// Selected master dropdown options -> quotation_scopes rows (name copied)
const buildScopeRows = async ({ scopeInclusionIds, scopeExclusionIds }, transaction) => {
  const ids = [...new Set([...scopeInclusionIds, ...scopeExclusionIds])];
  if (!ids.length) return [];

  const options = await MasterDropdownValue.findAll({
    where: { id: { [Op.in]: ids } },
    attributes: ["id", "typeCode", "name"],
    transaction,
  });
  const byId = new Map(options.map((option) => [option.id, option]));

  const toRows = (optionIds, typeCode, scopeType, label) =>
    optionIds.map((id, index) => {
      const option = byId.get(id);
      if (!option || option.typeCode !== typeCode) {
        throw new HttpError(400, `Scope ${label} option ${id} was not found.`);
      }
      return { scopeType, masterDropdownId: option.id, name: option.name, sortOrder: index + 1 };
    });

  return [
    ...toRows(scopeInclusionIds, MASTER_TYPE_CODES.SCOPE_INCLUSION, "INCLUSION", "inclusion"),
    ...toRows(scopeExclusionIds, MASTER_TYPE_CODES.SCOPE_EXCLUSION, "EXCLUSION", "exclusion"),
  ];
};

// "Warranty starts from" option (master dropdown) -> delivery.warrantyStartsFrom (name copied)
const resolveWarrantyStart = async (delivery, transaction) => {
  if (!delivery.warrantyStartsFromId) {
    delivery.warrantyStartsFromId = null;
    delivery.warrantyStartsFrom = null;
    return delivery;
  }
  const option = await MasterDropdownValue.findByPk(delivery.warrantyStartsFromId, {
    attributes: ["id", "typeCode", "name"],
    transaction,
  });
  if (!option || option.typeCode !== MASTER_TYPE_CODES.WARRANTY_STARTS_FROM) {
    throw new HttpError(400, "The selected warranty starts from option was not found.");
  }
  delivery.warrantyStartsFrom = option.name;
  return delivery;
};

// Replaces the payment terms, scopes and terms of a quotation
const replaceChildren = async (quotationId, grandTotal, { paymentTerms, scopeRows, terms }, transaction) => {
  const where = { quotationId };
  await Promise.all([
    QuotationPaymentTerm.destroy({ where, transaction }),
    QuotationScope.destroy({ where, transaction }),
    QuotationTerm.destroy({ where, transaction }),
  ]);

  await QuotationPaymentTerm.bulkCreate(buildPaymentRows(quotationId, grandTotal, paymentTerms), { transaction });
  if (scopeRows.length) {
    await QuotationScope.bulkCreate(scopeRows.map((row) => ({ ...row, quotationId })), { transaction });
  }
  if (terms.length) {
    await QuotationTerm.bulkCreate(
      terms.map((termText, index) => ({ quotationId, termNo: index + 1, termText })),
      { transaction }
    );
  }
};

// QT-2026-0012: next number of the current year
const nextQuotationNo = async (transaction) => {
  const prefix = `${QUOTATION_PREFIX}-${new Date().getFullYear()}-`;
  const [row] = await sequelize.query(
    `SELECT MAX(CAST(SUBSTRING(quotationNo, :start) AS UNSIGNED)) AS lastNo
       FROM quotations WHERE quotationNo LIKE :pattern`,
    {
      replacements: { start: prefix.length + 1, pattern: `${prefix}%` },
      type: QueryTypes.SELECT,
      transaction,
    }
  );
  return `${prefix}${String((Number(row?.lastNo) || 0) + 1).padStart(4, "0")}`;
};

// SENT quotations whose validUntil has passed become EXPIRED
const expireOverdue = (where, transaction) =>
  Quotation.update(
    { status: "EXPIRED" },
    { where: { ...where, status: "SENT", validUntil: { [Op.lt]: toISODate() } }, transaction }
  );

// Locks the tower row so two quotations can't take the same floors at the same time
const lockTower = (towerId, transaction) =>
  ProspectTower.findByPk(towerId, { attributes: ["id"], transaction, lock: transaction.LOCK.UPDATE });

// The quotation's floors can't be in another open or accepted quotation of the tower
const ensureOwnFloorsFree = (quotation, selection, transaction) =>
  ensureFloorsFree(quotation.towerId, selection, { exceptQuotationNo: quotation.quotationNo, transaction });

// An ACCEPTED quotation is final and locked
const ensureNotAccepted = (quotation) => {
  if (quotation.status === "ACCEPTED") {
    throw new HttpError(
      400,
      `${quotation.quotationCode} is accepted. It is the final version and can't be edited or revised.`
    );
  }
};

// Activity Timeline of the quotation's prospect: "Quotation QT-0001-R2 (Tower A) sent"
const logQuotation = async (quotation, action, text, userId, transaction, extra = {}) => {
  if (!quotation?.prospectId) return;
  const tower = quotation.towerId
    ? await ProspectTower.findByPk(quotation.towerId, { attributes: ["id", "towerName"], transaction })
    : null;
  await logActivity(
    {
      entityType: "prospect",
      entityId: quotation.prospectId,
      action,
      details: `Quotation ${quotation.quotationCode}${tower ? ` (${tower.towerName})` : ""} ${text}`,
      metadata: {
        quotationId: quotation.id,
        quotationCode: quotation.quotationCode,
        towerId: quotation.towerId,
        towerName: tower?.towerName,
        estimationId: quotation.estimationId,
        ...extra,
      },
      userId,
    },
    transaction
  );
};

const findForUpdate = async (id, transaction) => {
  const quotation = await Quotation.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!quotation) throw new HttpError(404, "Quotation not found.");
  return quotation;
};

// A SENT quotation past its validUntil is expired before any status change
const expireIfOverdue = async (quotation, transaction) => {
  if (quotation.status === "SENT" && quotation.validUntil < toISODate()) {
    await quotation.update({ status: "EXPIRED" }, { transaction });
  }
};

// Older revisions are read-only: only the latest one can be changed
const ensureLatestRevision = async (quotation, transaction) => {
  const newer = await Quotation.findOne({
    where: { quotationNo: quotation.quotationNo, revision: { [Op.gt]: quotation.revision } },
    attributes: ["quotationCode"],
    order: [["revision", "DESC"]],
    transaction,
  });
  if (newer) {
    throw new HttpError(
      409,
      `${quotation.quotationCode} is an older version. Only the latest version ${newer.quotationCode} can be changed.`
    );
  }
};

const USER_ATTRIBUTES = ["id", "name"];

const DETAIL_INCLUDE = [
  { model: ProspectTower, as: "tower", attributes: ["id", "towerName"] },
  { model: ProspectEstimation, as: "estimation", attributes: ["id", "estimationCode", "version", "status"] },
  { model: QuotationPaymentTerm, as: "paymentTerms" },
  { model: QuotationScope, as: "scopes" },
  { model: QuotationTerm, as: "terms" },
  { model: QuotationItem, as: "items" },
  { model: QuotationFloor, as: "floors", attributes: ["id", "floorId", "floorLabel", "sortOrder"] },
  { model: User, as: "creator", attributes: USER_ATTRIBUTES },
  { model: User, as: "sender", attributes: USER_ATTRIBUTES },
  { model: User, as: "accepter", attributes: USER_ATTRIBUTES },
  { model: User, as: "rejecter", attributes: USER_ATTRIBUTES },
];

const LIST_INCLUDE = [
  { model: ProspectTower, as: "tower", attributes: ["id", "towerName"] },
  { model: QuotationFloor, as: "floors", attributes: ["id", "floorId", "floorLabel", "sortOrder"], separate: true },
  { model: User, as: "creator", attributes: USER_ATTRIBUTES },
];

const findQuotationDetail = (id) => Quotation.findByPk(id, { include: DETAIL_INCLUDE });

const userRef = (user, id) => (user ? { id: user.id, name: user.name } : id ? { id } : null);
const bySortOrder = (a, b) => a.sortOrder - b.sortOrder || a.id - b.id;

// DB row -> API response
const formatQuotation = (quotation) => {
  const q = quotation.toJSON ? quotation.toJSON() : quotation;
  const grandTotal = round2(q.grandTotal);
  const estimationTotal = round2(q.estimationTotal);
  const scopes = (q.scopes || []).slice().sort(bySortOrder);
  const scopesOf = (type) =>
    scopes
      .filter((scope) => scope.scopeType === type)
      .map(({ id, masterDropdownId, name }) => ({ id, masterDropdownId, name }));

  return {
    id: q.id,
    quotationNo: q.quotationNo,
    revision: q.revision,
    quotationCode: q.quotationCode,
    previousQuotationId: q.previousQuotationId,
    status: q.status,
    title: q.title,
    quotationDate: q.quotationDate,
    validUntil: q.validUntil,
    prospectId: q.prospectId,
    prospectProjectId: q.prospectProjectId,
    companyId: q.companyId,
    tower: q.tower ? { id: q.tower.id, name: q.tower.towerName } : { id: q.towerId },
    // allFloors: covers every floor of the tower (floors is then [])
    ...(q.floors && {
      allFloors: q.floors.length === 0,
      floors: q.floors
        .slice()
        .sort(bySortOrder)
        .map(({ floorId, floorLabel }) => ({ floorId, floorLabel })),
    }),
    estimation: {
      id: q.estimationId,
      estimationCode: q.estimationCode,
      version: q.estimationVersion,
      // status of the estimation now (e.g. SUPERSEDED after a new version)
      currentStatus: q.estimation?.status,
    },
    estimationTotal,
    subTotal: round2(q.subTotal),
    gstTotal: round2(q.gstTotal),
    labourTotal: round2(q.labourTotal),
    discountAmount: round2(q.discountAmount),
    grandTotal,
    differenceAmount: round2(grandTotal - estimationTotal),
    delivery: {
      deliveryPeriodValue: q.deliveryPeriodValue,
      deliveryPeriodUnit: q.deliveryPeriodUnit,
      deliveryLocation: q.deliveryLocation,
      mobilisationDays: q.mobilisationDays,
      executionPeriodValue: q.executionPeriodValue,
      executionPeriodUnit: q.executionPeriodUnit,
      warrantyMonths: q.warrantyMonths,
      warrantyStartsFromId: q.warrantyStartsFromId,
      warrantyStartsFrom: q.warrantyStartsFrom,
      defectLiabilityMonths: q.defectLiabilityMonths,
    },
    ...(q.paymentTerms && {
      paymentTerms: q.paymentTerms
        .slice()
        .sort(bySortOrder)
        .map(({ id, milestoneName, percent, amount, sortOrder }) => ({
          id,
          milestoneName,
          percent: round2(percent),
          amount: round2(amount),
          sortOrder,
        })),
    }),
    ...(q.scopes && { scopeInclusions: scopesOf("INCLUSION"), scopeExclusions: scopesOf("EXCLUSION") }),
    // [] for a quotation made before quotation_items: the client shows the BOQ's lines then
    ...(q.items && {
      items: q.items
        .slice()
        .sort(bySortOrder)
        .map((item) => ({
          id: item.id,
          estimationItemId: item.estimationItemId,
          lineType: item.lineType,
          masterListId: item.masterListId,
          itemCode: item.itemCode,
          name: item.name,
          brand: item.brand,
          modelNumber: item.modelNumber,
          hsnCode: item.hsnCode,
          unit: item.unit,
          quantity: round2(item.quantity),
          unitPrice: round2(item.unitPrice),
          gstRate: round2(item.gstRate),
          taxableAmount: round2(item.taxableAmount),
          gstAmount: round2(item.gstAmount),
          labourInstallationCharge: round2(item.labourInstallationCharge),
          labourInstallationAmount: round2(item.labourInstallationAmount),
          labourInstallationGstPercent: round2(item.labourInstallationGstPercent),
          labourInstallationGstAmount: round2(item.labourInstallationGstAmount),
          totalPrice: round2(item.totalPrice),
        })),
    }),
    ...(q.terms && {
      termsAndConditions: q.terms
        .slice()
        .sort((a, b) => a.termNo - b.termNo)
        .map(({ termNo, termText }) => ({ termNo, termText })),
    }),
    remarks: q.remarks,
    sentAt: q.sentAt,
    sentBy: userRef(q.sender, q.sentBy),
    acceptedAt: q.acceptedAt,
    acceptedBy: userRef(q.accepter, q.acceptedBy),
    rejectedAt: q.rejectedAt,
    rejectedBy: userRef(q.rejecter, q.rejectedBy),
    rejectedReason: q.rejectedReason,
    createdBy: userRef(q.creator, q.createdBy),
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
  };
};

// shared with the Clients screen (clientController: a client's quotations)
exports.formatQuotation = formatQuotation;
exports.findQuotationDetail = findQuotationDetail;
exports.QUOTATION_LIST_INCLUDE = LIST_INCLUDE;
exports.expireOverdueQuotations = (where) => expireOverdue(where);

const respondWithDetail = async (res, statusCode, quotationId, message) => {
  const quotation = await findQuotationDetail(quotationId);
  return res.status(statusCode).json({
    success: true,
    message: typeof message === "function" ? message(quotation) : message,
    data: formatQuotation(quotation),
  });
};

/* ------------------------------------------------------------------ */
/* Reference BOQ options                                               */
/* ------------------------------------------------------------------ */

// GET /api/quotation/approvedEstimations?prospectId=&towerId=
// Approved estimation versions for the "Reference BOQ" dropdown
exports.getApprovedEstimations = async (req, res) => {
  try {
    const where = { prospectId: req.query.prospectId, status: "APPROVED" };
    if (req.query.towerId) where.towerId = req.query.towerId;

    const estimations = await ProspectEstimation.findAll({
      where,
      attributes: ["id", "towerId", "estimationCode", "version", "subTotal", "gstTotal", "labourTotal", "grandTotal", "approvedAt"],
      include: [{ model: ProspectTower, as: "tower", attributes: ["id", "towerName"] }],
      order: [["towerId", "ASC"], ["version", "DESC"]],
    });

    return res.status(200).json({
      success: true,
      message: "Approved BOQs fetched successfully.",
      data: estimations.map((estimation) => ({
        id: estimation.id,
        towerId: estimation.towerId,
        towerName: estimation.tower?.towerName || null,
        estimationCode: estimation.estimationCode,
        version: estimation.version,
        label: `${estimation.estimationCode} / V${String(estimation.version).padStart(2, "0")}`,
        amount: round2(estimation.grandTotal),
        subTotal: round2(estimation.subTotal),
        gstTotal: round2(estimation.gstTotal),
        labourTotal: round2(estimation.labourTotal),
        approvedAt: estimation.approvedAt,
      })),
    });
  } catch (error) {
    return sendError(res, error, "Failed to get approved BOQs.", "Get Approved Estimations Error");
  }
};

// GET /api/quotation/estimationFloors/:estimationId?exceptQuotationId=
// Floors of the reference BOQ's tower for the quotation form (quantities + the quotation holding each floor)
exports.getEstimationFloors = async (req, res) => {
  try {
    const data = await estimationFloors(req.params.estimationId, req.query.exceptQuotationId);
    return res.status(200).json({ success: true, message: "Floors fetched successfully.", data });
  } catch (error) {
    if (error instanceof FloorError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    return sendError(res, error, "Failed to get the floors of the BOQ.", "Get Estimation Floors Error");
  }
};

/* ------------------------------------------------------------------ */
/* Create / read / edit                                                */
/* ------------------------------------------------------------------ */

// POST /api/quotation/add
exports.createQuotation = async (req, res) => {
  try {
    const { prospectId, towerId, estimationId } = req.body;
    const input = readQuotationInput(req.body);
    checkQuotationInput(input);

    const quotationId = await runInTransaction(async (transaction) => {
      // locks the tower so two users can't open two quotations for it at once
      const tower = await ProspectTower.findByPk(towerId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!tower) throw new HttpError(404, "Tower not found.");

      const prospect = await Prospect.findByPk(prospectId, { attributes: ["id", "companyId"], transaction });
      if (!prospect) throw new HttpError(404, "Prospect not found.");

      const estimation = await getApprovedEstimation(estimationId, { prospectId, towerId }, transaction);

      await expireOverdue({ towerId }, transaction);
      const selection = await resolveFloorSelection(towerId, input.floorIds, transaction);
      await ensureFloorsFree(towerId, selection, { transaction });

      const scopeRows = await buildScopeRows(input, transaction);
      await resolveWarrantyStart(input.delivery, transaction);
      const quotationNo = await nextQuotationNo(transaction);
      const lines = withoutEmptyItems(
        applyLineChanges(await linesFromEstimation(estimation.id, selection, transaction), input.items),
        selection
      );
      if (!lines.length) throw new HttpError(400, "The selected floors have no BOQ items. Select other floors.");
      const snapshot = snapshotFromLines(estimation, lines);

      const quotation = await Quotation.create(
        {
          quotationNo,
          revision: 1,
          quotationCode: `${quotationNo}-R1`,
          previousQuotationId: null,
          prospectId,
          prospectProjectId: estimation.prospectProjectId,
          towerId,
          companyId: prospect.companyId ?? null,
          title: input.title,
          status: "DRAFT",
          quotationDate: input.quotationDate,
          validUntil: input.validUntil,
          remarks: input.remarks ?? null,
          ...snapshot,
          ...input.delivery,
          createdBy: req.user.id,
        },
        { transaction }
      );

      await replaceChildren(quotation.id, snapshot.grandTotal, { ...input, scopeRows }, transaction);
      await replaceLines(quotation.id, lines, transaction);
      await replaceFloors(quotation.id, selection, transaction);
      await logQuotation(quotation, ACTIVITY_ACTIONS.QUOTATION_CREATED, "created", req.user.id, transaction, {
        grandTotal: snapshot.grandTotal,
      });
      return quotation.id;
    });

    return respondWithDetail(res, 201, quotationId, (q) => `Quotation ${q.quotationCode} created successfully.`);
  } catch (error) {
    return sendError(res, error, "Failed to create quotation.", "Create Quotation Error");
  }
};

// GET /api/quotation/list?prospectId=&prospectProjectId=&towerId=&estimationId=&companyId=&status=&latestOnly=&searchTerm=&page=&limit=
exports.listQuotations = async (req, res) => {
  try {
    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const { prospectId, prospectProjectId, towerId, estimationId, companyId, status, latestOnly } = req.query;

    await expireOverdue({});

    const where = {};
    if (prospectId) where.prospectId = prospectId;
    if (prospectProjectId) where.prospectProjectId = prospectProjectId;
    if (towerId) where.towerId = towerId;
    if (estimationId) where.estimationId = estimationId;
    if (companyId) where.companyId = companyId;
    if (status) {
      where.status = { [Op.in]: String(status).split(",").map((value) => value.trim().toUpperCase()) };
    }
    if (searchTerm) {
      where[Op.or] = [
        { quotationCode: { [Op.like]: `%${searchTerm}%` } },
        { title: { [Op.like]: `%${searchTerm}%` } },
      ];
    }
    // only the newest revision of each quotation number
    if (latestOnly === "true") {
      where.id = {
        [Op.notIn]: sequelize.literal(
          "(SELECT q2.previousQuotationId FROM quotations AS q2 WHERE q2.previousQuotationId IS NOT NULL)"
        ),
      };
    }

    const { rows, count } = await Quotation.findAndCountAll({
      where,
      include: LIST_INCLUDE,
      order: [["createdAt", "DESC"], ["id", "DESC"]],
      distinct: true,
      ...(isAll ? {} : { limit, offset }),
    });

    return res.status(200).json({
      success: true,
      message: "Quotations fetched successfully.",
      data: rows.map(formatQuotation),
      pagination: {
        totalRecords: count,
        totalPages: isAll ? 1 : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get quotations.", "List Quotations Error");
  }
};

// GET /api/quotation/getById/:id
exports.getQuotationById = async (req, res) => {
  try {
    const { id } = req.params;
    await expireOverdue({ id });

    const quotation = await findQuotationDetail(id);
    if (!quotation) throw new HttpError(404, "Quotation not found.");

    return res.status(200).json({
      success: true,
      message: "Quotation fetched successfully.",
      data: formatQuotation(quotation),
    });
  } catch (error) {
    return sendError(res, error, "Failed to get quotation.", "Get Quotation Error");
  }
};

// GET /api/quotation/revisions/:quotationNo   (R1, R2, R3 ... of one quotation)
exports.getQuotationRevisions = async (req, res) => {
  try {
    const { quotationNo } = req.params;
    await expireOverdue({ quotationNo });

    const revisions = await Quotation.findAll({
      where: { quotationNo },
      include: LIST_INCLUDE,
      order: [["revision", "ASC"]],
    });
    if (!revisions.length) throw new HttpError(404, "Quotation not found.");

    return res.status(200).json({
      success: true,
      message: "Quotation revisions fetched successfully.",
      data: revisions.map(formatQuotation),
    });
  } catch (error) {
    return sendError(res, error, "Failed to get quotation revisions.", "Get Quotation Revisions Error");
  }
};

// The estimation a revision of source is based on: the given one, else the source's (must still be approved)
const revisionEstimation = async (source, estimationId, transaction) => {
  try {
    return await getApprovedEstimation(
      estimationId || source.estimationId,
      { prospectId: source.prospectId, towerId: source.towerId },
      transaction
    );
  } catch (error) {
    if (!estimationId && error instanceof HttpError) {
      throw new HttpError(
        400,
        `${source.estimationCode} is no longer approved. Select the latest approved BOQ to make a new version.`
      );
    }
    throw error;
  }
};

// Creates the next revision (DRAFT) of source, the latest revision. Returns its id.
// input (the edit form) given: the revision gets those values and line changes.
// input not given: everything is copied from source; dates are today + the same validity length.
// A SENT source becomes SUPERSEDED. An ACCEPTED source is final and can't be revised.
const createRevision = async (source, { estimationId, input, quotationDate, validUntil }, userId, transaction) => {
  ensureNotAccepted(source);
  if (!REVISABLE_STATUSES.includes(source.status)) {
    const hint = {
      DRAFT: "Edit the draft instead.",
      SUPERSEDED: "Change the latest version instead.",
    }[source.status];
    throw new HttpError(400, `A ${source.status.toLowerCase()} quotation can't be revised. ${hint || ""}`.trim());
  }
  await ensureLatestRevision(source, transaction);
  await lockTower(source.towerId, transaction);

  const estimation = await revisionEstimation(source, estimationId, transaction);
  // the edit form's floors, else the same floors as source
  const currentSelection = await currentFloorSelection(source, transaction);
  const selection = input?.floorIds !== undefined
    ? await resolveFloorSelection(source.towerId, input.floorIds, transaction)
    : currentSelection;
  await ensureOwnFloorsFree(source, selection, transaction);

  let dates;
  if (input) {
    dates = { quotationDate: input.quotationDate, validUntil: input.validUntil };
  } else {
    const start = quotationDate || toISODate();
    const validityDays = Math.max(daysBetween(source.quotationDate, source.validUntil), 0);
    dates = { quotationDate: start, validUntil: validUntil || addDays(start, validityDays) };
  }
  if (dates.validUntil < dates.quotationDate) {
    throw new HttpError(400, "Valid until must be on or after the quotation date.");
  }

  const sameEstimation = estimation.id === source.estimationId;
  const lines = withoutEmptyItems(
    applyLineChanges(
      await baseLines(source, estimation, selection, currentSelection, transaction),
      input?.items || []
    ),
    selection
  );
  if (!lines.length) throw new HttpError(400, "The selected floors have no BOQ items. Select other floors.");
  const snapshot = snapshotFromLines(estimation, lines, sameEstimation ? source.discountAmount : 0);
  const revision = source.revision + 1;
  if (input) await resolveWarrantyStart(input.delivery, transaction);

  const details = input
    ? {
        title: input.title,
        ...input.delivery,
        remarks: input.remarks === undefined ? source.remarks : input.remarks,
      }
    : {
        title: source.title,
        deliveryPeriodValue: source.deliveryPeriodValue,
        deliveryPeriodUnit: source.deliveryPeriodUnit,
        deliveryLocation: source.deliveryLocation,
        mobilisationDays: source.mobilisationDays,
        executionPeriodValue: source.executionPeriodValue,
        executionPeriodUnit: source.executionPeriodUnit,
        warrantyMonths: source.warrantyMonths,
        warrantyStartsFromId: source.warrantyStartsFromId,
        warrantyStartsFrom: source.warrantyStartsFrom,
        defectLiabilityMonths: source.defectLiabilityMonths,
        remarks: source.remarks,
      };

  const revised = await Quotation.create(
    {
      quotationNo: source.quotationNo,
      revision,
      quotationCode: `${source.quotationNo}-R${revision}`,
      previousQuotationId: source.id,
      prospectId: source.prospectId,
      prospectProjectId: estimation.prospectProjectId,
      towerId: source.towerId,
      companyId: source.companyId,
      status: "DRAFT",
      ...dates,
      ...snapshot,
      ...details,
      createdBy: userId,
    },
    { transaction }
  );

  let children;
  if (input) {
    children = { ...input, scopeRows: await buildScopeRows(input, transaction) };
  } else {
    // copy payment terms (amounts recalculated), scopes and terms
    const where = { quotationId: source.id };
    const [paymentTerms, scopes, terms] = await Promise.all([
      QuotationPaymentTerm.findAll({ where, order: [["sortOrder", "ASC"], ["id", "ASC"]], transaction }),
      QuotationScope.findAll({ where, order: [["sortOrder", "ASC"], ["id", "ASC"]], transaction }),
      QuotationTerm.findAll({ where, order: [["termNo", "ASC"]], transaction }),
    ]);
    children = {
      paymentTerms: paymentTerms.map(({ milestoneName, percent }) => ({ milestoneName, percent })),
      scopeRows: scopes.map(({ scopeType, masterDropdownId, name, sortOrder }) => ({
        scopeType,
        masterDropdownId,
        name,
        sortOrder,
      })),
      terms: terms.map((term) => term.termText),
    };
  }
  await replaceChildren(revised.id, snapshot.grandTotal, children, transaction);
  await replaceLines(revised.id, lines, transaction);
  await replaceFloors(revised.id, selection, transaction);

  if (SUPERSEDED_BY_REVISION.includes(source.status)) {
    await source.update({ status: "SUPERSEDED" }, { transaction });
  }

  await logQuotation(revised, ACTIVITY_ACTIONS.QUOTATION_REVISED, `created as a new version of ${source.quotationCode}`, userId, transaction, {
    previousQuotationId: source.id,
    grandTotal: snapshot.grandTotal,
  });

  return revised.id;
};

// PUT /api/quotation/edit/:id   (same body as create, tower can't change; latest version only)
// DRAFT: changed in place. SENT / REJECTED / EXPIRED / CANCELLED: the changes are
// saved as the next revision (DRAFT) and this one stays as it was (SENT -> SUPERSEDED).
// ACCEPTED: final, can't be edited.
exports.updateQuotation = async (req, res) => {
  try {
    const { id } = req.params;
    const input = readQuotationInput(req.body);
    checkQuotationInput(input);

    const result = await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      await expireIfOverdue(quotation, transaction);
      ensureNotAccepted(quotation);
      await ensureLatestRevision(quotation, transaction);

      if (quotation.status !== "DRAFT") {
        const newId = await createRevision(
          quotation,
          { estimationId: req.body.estimationId, input },
          req.user.id,
          transaction
        );
        return { id: newId, newRevision: true, from: quotation.quotationCode };
      }

      await lockTower(quotation.towerId, transaction);
      // the BOQ can be switched to another approved version of the same tower;
      // a new BOQ brings its own lines, the same BOQ keeps the quotation's lines
      const estimation = await getApprovedEstimation(
        req.body.estimationId || quotation.estimationId,
        { prospectId: quotation.prospectId, towerId: quotation.towerId },
        transaction
      );
      const currentSelection = await currentFloorSelection(quotation, transaction);
      const selection = input.floorIds !== undefined
        ? await resolveFloorSelection(quotation.towerId, input.floorIds, transaction)
        : currentSelection;
      await ensureOwnFloorsFree(quotation, selection, transaction);

      const sameEstimation = estimation.id === quotation.estimationId;
      const lines = withoutEmptyItems(
        applyLineChanges(
          await baseLines(quotation, estimation, selection, currentSelection, transaction),
          input.items
        ),
        selection
      );
      if (!lines.length) throw new HttpError(400, "The selected floors have no BOQ items. Select other floors.");
      const snapshot = snapshotFromLines(estimation, lines, sameEstimation ? quotation.discountAmount : 0);
      const scopeRows = await buildScopeRows(input, transaction);
      await resolveWarrantyStart(input.delivery, transaction);

      await quotation.update(
        {
          title: input.title,
          quotationDate: input.quotationDate,
          validUntil: input.validUntil,
          ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
          prospectProjectId: estimation.prospectProjectId,
          ...snapshot,
          ...input.delivery,
        },
        { transaction }
      );
      await replaceChildren(quotation.id, snapshot.grandTotal, { ...input, scopeRows }, transaction);
      await replaceLines(quotation.id, lines, transaction);
      await replaceFloors(quotation.id, selection, transaction);
      await logQuotation(quotation, ACTIVITY_ACTIONS.QUOTATION_UPDATED, "updated", req.user.id, transaction, {
        grandTotal: snapshot.grandTotal,
      });
      return { id: quotation.id, newRevision: false };
    });

    return respondWithDetail(res, result.newRevision ? 201 : 200, result.id, (q) =>
      result.newRevision
        ? `Changes saved as new version ${q.quotationCode} (draft). ${result.from} is now read-only.`
        : `Quotation ${q.quotationCode} updated successfully.`
    );
  } catch (error) {
    return sendError(res, error, "Failed to update quotation.", "Update Quotation Error");
  }
};

/* ------------------------------------------------------------------ */
/* Status changes                                                      */
/* ------------------------------------------------------------------ */

// POST /api/quotation/:id/send   DRAFT -> SENT
exports.sendQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      await ensureLatestRevision(quotation, transaction);
      if (quotation.status !== "DRAFT") {
        throw new HttpError(400, `Only a draft quotation can be sent. ${quotation.quotationCode} is ${quotation.status.toLowerCase()}.`);
      }
      if (quotation.validUntil < toISODate()) {
        throw new HttpError(400, "The valid until date has passed. Update it before sending.");
      }
      await lockTower(quotation.towerId, transaction);
      await ensureOwnFloorsFree(quotation, await currentFloorSelection(quotation, transaction), transaction);

      const estimation = await ProspectEstimation.findByPk(quotation.estimationId, {
        attributes: ["id", "status", "estimationCode"],
        transaction,
      });
      if (!estimation || estimation.status !== "APPROVED") {
        throw new HttpError(
          400,
          `${quotation.estimationCode} is no longer approved. Edit the quotation and select the latest approved BOQ.`
        );
      }

      const terms = await QuotationPaymentTerm.findAll({ where: { quotationId: quotation.id }, attributes: ["percent"], transaction });
      const total = round2(terms.reduce((sum, term) => sum + Number(term.percent), 0));
      if (total !== 100) {
        throw new HttpError(400, `Payment milestones add up to ${total}%. They must total 100% before sending.`);
      }

      await quotation.update({ status: "SENT", sentAt: new Date(), sentBy: req.user.id }, { transaction });
      await logQuotation(quotation, ACTIVITY_ACTIONS.QUOTATION_SENT, "sent", req.user.id, transaction);
    });

    return respondWithDetail(res, 200, id, (q) => `Quotation ${q.quotationCode} marked as sent.`);
  } catch (error) {
    return sendError(res, error, "Failed to send quotation.", "Send Quotation Error");
  }
};

// POST /api/quotation/:id/accept   SENT -> ACCEPTED   body: { remarks? }
// Only one ACCEPTED quotation per tower; it becomes the final version and is locked.
exports.acceptQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      // locks the tower so two quotations of the same floors can't be accepted at the same time
      await lockTower(quotation.towerId, transaction);
      await expireIfOverdue(quotation, transaction);

      await ensureLatestRevision(quotation, transaction);
      if (quotation.status === "EXPIRED") {
        throw new HttpError(400, `${quotation.quotationCode} expired on ${quotation.validUntil}. Revise it to send a valid quotation.`);
      }
      if (quotation.status !== "SENT") {
        throw new HttpError(400, `Only a sent quotation can be accepted. ${quotation.quotationCode} is ${quotation.status.toLowerCase()}.`);
      }
      await ensureOwnFloorsFree(quotation, await currentFloorSelection(quotation, transaction), transaction);

      await quotation.update(
        {
          status: "ACCEPTED",
          acceptedAt: new Date(),
          acceptedBy: req.user.id,
          ...(req.body.remarks !== undefined ? { remarks: textOrNull(req.body.remarks) } : {}),
        },
        { transaction }
      );
      await logQuotation(quotation, ACTIVITY_ACTIONS.QUOTATION_ACCEPTED, "accepted", req.user.id, transaction, {
        grandTotal: Number(quotation.grandTotal),
      });
      // a tower already converted: this quotation joins its project (floor-wise part), whose
      // contract value becomes the total of the tower's accepted quotations
      await towerProjects.syncContractValue(quotation.towerId, transaction);
    });

    return respondWithDetail(res, 200, id, (q) => `Quotation ${q.quotationCode} accepted.`);
  } catch (error) {
    return sendError(res, error, "Failed to accept quotation.", "Accept Quotation Error");
  }
};

// POST /api/quotation/:id/reject   SENT / EXPIRED -> REJECTED   body: { reason }
exports.rejectQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      await expireIfOverdue(quotation, transaction);

      await ensureLatestRevision(quotation, transaction);
      if (!["SENT", "EXPIRED"].includes(quotation.status)) {
        throw new HttpError(400, `Only a sent quotation can be rejected. ${quotation.quotationCode} is ${quotation.status.toLowerCase()}.`);
      }

      await quotation.update(
        {
          status: "REJECTED",
          rejectedAt: new Date(),
          rejectedBy: req.user.id,
          rejectedReason: String(req.body.reason).trim(),
        },
        { transaction }
      );
      await logQuotation(
        quotation,
        ACTIVITY_ACTIONS.QUOTATION_REJECTED,
        `rejected: ${quotation.rejectedReason}`,
        req.user.id,
        transaction,
        { reason: quotation.rejectedReason }
      );
    });

    return respondWithDetail(res, 200, id, (q) => `Quotation ${q.quotationCode} rejected.`);
  } catch (error) {
    return sendError(res, error, "Failed to reject quotation.", "Reject Quotation Error");
  }
};

// POST /api/quotation/:id/cancel   DRAFT / SENT -> CANCELLED   body: { remarks? }
exports.cancelQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      await expireIfOverdue(quotation, transaction);

      await ensureLatestRevision(quotation, transaction);
      if (!OPEN_STATUSES.includes(quotation.status)) {
        throw new HttpError(400, `Only a draft or sent quotation can be cancelled. ${quotation.quotationCode} is ${quotation.status.toLowerCase()}.`);
      }

      await quotation.update(
        {
          status: "CANCELLED",
          ...(req.body.remarks !== undefined ? { remarks: textOrNull(req.body.remarks) } : {}),
        },
        { transaction }
      );
      await logQuotation(quotation, ACTIVITY_ACTIONS.QUOTATION_CANCELLED, "cancelled", req.user.id, transaction);
    });

    return respondWithDetail(res, 200, id, (q) => `Quotation ${q.quotationCode} cancelled.`);
  } catch (error) {
    return sendError(res, error, "Failed to cancel quotation.", "Cancel Quotation Error");
  }
};

// POST /api/quotation/:id/revise
// body: { estimationId?, quotationDate?, validUntil? }
// Copies the latest revision into the next revision (DRAFT) as it is. estimationId switches
// to a newer approved BOQ version after a scope change. A SENT source becomes SUPERSEDED.
// An ACCEPTED quotation (or any quotation of a tower that has one) can't be revised.
exports.reviseQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    const newId = await runInTransaction(async (transaction) => {
      const source = await findForUpdate(id, transaction);
      await expireIfOverdue(source, transaction);
      const { estimationId, quotationDate, validUntil } = req.body;
      return createRevision(source, { estimationId, quotationDate, validUntil }, req.user.id, transaction);
    });

    return respondWithDetail(res, 201, newId, (q) => `Revision ${q.quotationCode} created as draft.`);
  } catch (error) {
    return sendError(res, error, "Failed to revise quotation.", "Revise Quotation Error");
  }
};

// DELETE /api/quotation/delete/:id   (DRAFT only)
// Deleting a draft revision brings back the revision it replaced.
exports.deleteQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    const deleted = await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      if (quotation.status !== "DRAFT") {
        throw new HttpError(400, `Only a draft quotation can be deleted. ${quotation.quotationCode} is ${quotation.status.toLowerCase()}.`);
      }

      if (quotation.previousQuotationId) {
        const previous = await Quotation.findByPk(quotation.previousQuotationId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (previous?.status === "SUPERSEDED") {
          let status = "SENT";
          if (previous.acceptedAt) status = "ACCEPTED";
          else if (previous.validUntil < toISODate()) status = "EXPIRED";
          await previous.update({ status }, { transaction });
        }
      }

      // logged first: the row (and its id) is gone after destroy
      await logQuotation(quotation, ACTIVITY_ACTIONS.QUOTATION_DELETED, "(draft) deleted", req.user.id, transaction);

      // payment terms, scopes, terms and items are removed by ON DELETE CASCADE
      await quotation.destroy({ transaction });
      return { id: quotation.id, quotationCode: quotation.quotationCode };
    });

    return res.status(200).json({
      success: true,
      message: `Quotation ${deleted.quotationCode} deleted successfully.`,
      data: deleted,
    });
  } catch (error) {
    return sendError(res, error, "Failed to delete quotation.", "Delete Quotation Error");
  }
};
