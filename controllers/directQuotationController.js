// Direct quotations: a quotation for a client (an existing client, or a new one added from the
// form) made from Item Master items, with no prospect / BOQ. Kept apart from the prospect
// quotations (quotationController.js). Mounted at /api/directQuotation.
//
//   DRAFT ──send──► SENT ──accept──► ACCEPTED (final: locked, no edit / revise / cancel)
//     │               ├──reject──► REJECTED ──edit / revise──► next revision (DRAFT)
//     │               ├──edit / revise──► next revision (DRAFT), this one -> SUPERSEDED
//     │               └──validUntil passed──► EXPIRED ──edit / revise──► next revision
//     └── edit in place / cancel / delete
//
// Client: body.clientId (existing client of the company) or body.newClient (saved in clients
// with source DIRECT and a CLT- code, in the same transaction). The client's details are copied
// onto the quotation (clientName, clientGstin ...) so a later client edit doesn't change it.
//
// Lines: ITEM lines come from the Item Master (masterListId): name, HSN, unit and GST % are copied
// from it; quantity and rate come from the request. OTHER_CHARGE lines are typed in, with a GST
// rate between 0 and 100%.
// GST: client state code = company state code -> CGST + SGST (half each), else IGST.
// Amounts are always calculated here, never taken from the request.

const { Op, QueryTypes } = require("sequelize");
const {
  sequelize,
  DirectQuotation,
  DirectQuotationItem,
  DirectQuotationPaymentTerm,
  DirectQuotationScope,
  DirectQuotationTerm,
  Client,
  Company,
  CompanyGstRegistration,
  MasterList,
  MasterDropdownValue,
  User,
  SalesOrder,
} = require("../models");
const { validateQueryParams } = require("../utils/validateQueryParams");
const { MASTER_TYPE_CODES, ACTIVITY_ACTIONS } = require("../utils/constants");
const { logActivity } = require("../services/activityLogService");
const {
  DEFAULT_COMPANY_STATE_CODE,
  stateCodeFromGstin,
  stateCodeFromName,
  stateName,
} = require("../utils/gstStateCodes");

const QUOTATION_PREFIX = "DQT";
const CLIENT_PREFIX = "CLT";
const OPEN_STATUSES = ["DRAFT", "SENT"];
// ACCEPTED is final: it can't be revised
// REJECTED is closed like ACCEPTED: it can't be edited or revised (make a new quotation instead)
const REVISABLE_STATUSES = ["SENT", "EXPIRED", "CANCELLED"];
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
  if (error instanceof HttpError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({
      success: false,
      message: "A quotation or client with this number already exists. Please try again.",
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
const isTrue = (value) => value === true || value === "true";

// Runs work(transaction) and commits; retries when two users got the same quotation / client number.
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

// Highest number used after prefix in table.column (DQT-2026-0012 -> 12)
const lastNumber = async (table, column, prefix, transaction) => {
  const [row] = await sequelize.query(
    `SELECT MAX(CAST(SUBSTRING(\`${column}\`, :start) AS UNSIGNED)) AS lastNo
       FROM \`${table}\` WHERE \`${column}\` LIKE :pattern`,
    {
      replacements: { start: prefix.length + 1, pattern: `${prefix}%` },
      type: QueryTypes.SELECT,
      transaction,
    }
  );
  return Number(row?.lastNo) || 0;
};

// DQT-2026-0012: next number of the current year
const nextQuotationNo = async (transaction) => {
  const prefix = `${QUOTATION_PREFIX}-${new Date().getFullYear()}-`;
  const lastNo = await lastNumber("direct_quotations", "quotationNo", prefix, transaction);
  return `${prefix}${String(lastNo + 1).padStart(4, "0")}`;
};

// CLT-2026-7: same numbering as clients converted from prospects
const nextClientCode = async (transaction) => {
  const prefix = `${CLIENT_PREFIX}-${new Date().getFullYear()}-`;
  return `${prefix}${(await lastNumber("clients", "clientCode", prefix, transaction)) + 1}`;
};

/* ---------------- request body ---------------- */

const readNewClient = (data) => {
  const gstin = textOrNull(data.gstin)?.toUpperCase() ?? null;
  const unregistered = isTrue(data.unregistered);
  return {
    name: String(data.name || "").trim(),
    legalName: textOrNull(data.legalName),
    contactPerson: textOrNull(data.contactPerson),
    // the form calls it phone
    mobile: textOrNull(data.mobile ?? data.phone),
    email: textOrNull(data.email)?.toLowerCase() ?? null,
    gstin: unregistered ? null : gstin,
    stateCode: textOrNull(data.stateCode),
    billingAddress: textOrNull(data.billingAddress),
    // as shown by the GSTIN fetch (Active / Cancelled ..., Regular / Composition ...)
    gstStatus: unregistered ? null : textOrNull(data.gstStatus),
    taxpayerType: unregistered ? null : textOrNull(data.taxpayerType),
    unregistered,
  };
};

// "line 1\nline 2" or ["line 1", "line 2"] -> ["line 1", "line 2"]
const readTerms = (body) => {
  if (Array.isArray(body.termsAndConditions)) {
    return body.termsAndConditions.map((term) => String(term || "").trim()).filter(Boolean);
  }
  if (typeof body.termsText === "string") {
    return body.termsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  }
  return [];
};

// Request body (validated by directQuotationValidation) -> clean values
const readQuotationInput = (body = {}) => {
  const delivery = body.delivery && typeof body.delivery === "object" ? body.delivery : {};

  return {
    clientId: intOrNull(body.clientId),
    newClient: body.newClient && typeof body.newClient === "object" ? readNewClient(body.newClient) : null,
    title: String(body.title || "").trim(),
    quotationDate: body.quotationDate,
    validUntil: body.validUntil,
    // undefined = keep the current value on edit
    siteAddress: body.siteAddress === undefined ? undefined : textOrNull(body.siteAddress),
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
    terms: readTerms(body),
    items: Array.isArray(body.items) ? body.items : [],
    // "Save & send": save, then mark as sent
    send: isTrue(body.send),
  };
};

// Rules that need more than one field
const checkQuotationInput = (input) => {
  if (input.clientId && input.newClient) {
    throw new HttpError(400, "Select an existing client or add a new client, not both.");
  }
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

  const client = input.newClient;
  if (client && client.gstin && client.stateCode && stateCodeFromGstin(client.gstin) !== client.stateCode) {
    throw new HttpError(
      400,
      `State code ${client.stateCode} doesn't match the GSTIN (it starts with ${client.gstin.slice(0, 2)}).`
    );
  }
};

/* ---------------- client ---------------- */

// GST state code of a client: saved code, else from the GSTIN, else from the state name
const clientStateCodeOf = (client) =>
  client.stateCode || stateCodeFromGstin(client.gstin) || stateCodeFromName(client.state) || null;

// GST state code of the company: its first GSTIN, else its state name, else the default
const companyStateCodeOf = async (companyId, transaction) => {
  const company = await Company.findByPk(companyId, {
    attributes: ["id", "state"],
    include: [
      {
        model: CompanyGstRegistration,
        as: "gstRegistrations",
        attributes: ["id", "gstin", "state"],
        required: false,
      },
    ],
    order: [[{ model: CompanyGstRegistration, as: "gstRegistrations" }, "id", "ASC"]],
    transaction,
  });
  if (!company) throw new HttpError(404, "Company not found.");

  for (const registration of company.gstRegistrations || []) {
    const code = stateCodeFromGstin(registration.gstin) || stateCodeFromName(registration.state);
    if (code) return code;
  }
  return stateCodeFromName(company.state) || DEFAULT_COMPANY_STATE_CODE;
};

// New client from the form -> clients row (source DIRECT)
const createDirectClient = async (data, companyId, user, transaction) => {
  if (data.gstin) {
    const existing = await Client.findOne({
      where: { companyId, gstin: data.gstin },
      attributes: ["id", "clientCode", "name"],
      transaction,
    });
    if (existing) {
      throw new HttpError(
        409,
        `${existing.name} (${existing.clientCode}) already has GSTIN ${data.gstin}. Select it as an existing client.`
      );
    }
  }

  const stateCode = data.stateCode || stateCodeFromGstin(data.gstin);
  const client = await Client.create(
    {
      clientCode: await nextClientCode(transaction),
      companyId,
      name: data.name,
      legalName: data.legalName,
      contactPerson: data.contactPerson,
      mobile: data.mobile,
      email: data.email,
      gstin: data.gstin,
      gstStatus: data.gstStatus,
      taxpayerType: data.taxpayerType,
      // characters 3-12 of a GSTIN are the PAN
      pan: data.gstin ? data.gstin.slice(2, 12) : null,
      billingAddress: data.billingAddress,
      state: stateCode ? stateName(stateCode) : null,
      stateCode,
      status: "ACTIVE",
      source: "DIRECT",
      createdBy: user?.id ?? null,
    },
    { transaction }
  );

  await logActivity(
    {
      entityType: "client",
      entityId: client.id,
      action: ACTIVITY_ACTIONS.CREATED,
      details: `Client ${client.clientCode} added from a direct quotation`,
      metadata: { source: "DIRECT" },
      userId: user?.id,
    },
    transaction
  );
  return client;
};

// The quotation's client: the new client (created now), the given client, else the current one
const resolveClient = async (input, { companyId, user, currentClientId = null }, transaction) => {
  if (input.newClient) return createDirectClient(input.newClient, companyId, user, transaction);

  const clientId = input.clientId || currentClientId;
  if (!clientId) throw new HttpError(400, "Select a client or add a new client.");

  const client = await Client.findByPk(clientId, { transaction });
  if (!client) throw new HttpError(404, "Client not found.");
  if (Number(client.companyId) !== Number(companyId)) {
    throw new HttpError(400, `${client.name} belongs to another company.`);
  }
  // a quotation already made for an inactive client can still be edited
  if (client.status !== "ACTIVE" && Number(clientId) !== Number(currentClientId)) {
    throw new HttpError(400, `${client.name} (${client.clientCode}) is inactive.`);
  }
  return client;
};

// Client details copied onto the quotation
const clientSnapshot = (client, siteAddress) => ({
  clientId: client.id,
  clientName: client.name,
  clientLegalName: client.legalName || null,
  clientContactPerson: client.contactPerson || null,
  clientMobile: client.mobile || null,
  clientEmail: client.email || null,
  clientGstin: client.gstin || null,
  clientGstStatus: client.gstin ? client.gstStatus || null : null,
  clientStateCode: clientStateCodeOf(client),
  clientBillingAddress: client.billingAddress || client.location || null,
  siteAddress,
});

/* ---------------- lines ---------------- */

// Request lines -> quotation lines (Item Master details copied for ITEM lines)
const buildLines = async (items, transaction) => {
  const masterIds = uniqueIds(items.filter((item) => item.lineType !== "OTHER_CHARGE").map((item) => item.masterListId));
  const masterItems = masterIds.length
    ? await MasterList.findAll({ where: { id: { [Op.in]: masterIds } }, transaction })
    : [];
  const byId = new Map(masterItems.map((item) => [Number(item.id), item]));

  return items.map((item, index) => {
    const quantity = round2(item.quantity);
    const unitPrice = round2(item.unitPrice);

    if (item.lineType === "OTHER_CHARGE") {
      const gstRate = round2(item.gstRate);
      if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
        throw new HttpError(400, `Line ${index + 1}: GST must be between 0 and 100%.`);
      }
      return {
        lineType: "OTHER_CHARGE",
        masterListId: null,
        itemCode: null,
        name: String(item.name || "").trim(),
        brand: null,
        modelNumber: null,
        hsnCode: textOrNull(item.hsnCode),
        unit: textOrNull(item.unit),
        quantity,
        unitPrice,
        gstRate,
      };
    }

    const master = byId.get(Number(item.masterListId));
    if (!master) throw new HttpError(400, `Line ${index + 1}: the item was not found in the Item Master.`);
    return {
      lineType: "ITEM",
      masterListId: master.id,
      itemCode: master.itemCode,
      name: master.productName,
      brand: master.brand || null,
      modelNumber: master.modelNumber || null,
      hsnCode: master.hsnCode || null,
      unit: master.unit || null,
      quantity,
      unitPrice,
      gstRate: round2(master.gstRate),
    };
  });
};

// Amounts of one line. INTRA_STATE: CGST + SGST (SGST takes the odd paisa), INTER_STATE: IGST.
const calculateLine = ({ quantity, unitPrice, gstRate }, taxType) => {
  const taxableAmount = round2(Number(quantity) * Number(unitPrice));
  const gstAmount = round2((taxableAmount * Number(gstRate)) / 100);
  const interState = taxType === "INTER_STATE";
  const cgstAmount = interState ? 0 : round2(gstAmount / 2);
  return {
    taxableAmount,
    cgstAmount,
    sgstAmount: interState ? 0 : round2(gstAmount - cgstAmount),
    igstAmount: interState ? gstAmount : 0,
    gstAmount,
    totalPrice: round2(taxableAmount + gstAmount),
  };
};

const totalsOf = (lines, taxType) => {
  const sum = { subTotal: 0, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, gstTotal: 0, grandTotal: 0 };
  for (const line of lines) {
    const values = calculateLine(line, taxType);
    sum.subTotal += values.taxableAmount;
    sum.cgstTotal += values.cgstAmount;
    sum.sgstTotal += values.sgstAmount;
    sum.igstTotal += values.igstAmount;
    sum.gstTotal += values.gstAmount;
    sum.grandTotal += values.totalPrice;
  }
  return Object.fromEntries(Object.entries(sum).map(([key, value]) => [key, round2(value)]));
};

const LINE_FIELDS = [
  "lineType", "masterListId", "itemCode", "name", "brand", "modelNumber", "hsnCode", "unit",
  "quantity", "unitPrice", "gstRate",
];

const replaceLines = async (quotationId, lines, taxType, transaction) => {
  await DirectQuotationItem.destroy({ where: { quotationId }, transaction });
  if (!lines.length) return;
  await DirectQuotationItem.bulkCreate(
    lines.map((line, index) => ({
      ...Object.fromEntries(LINE_FIELDS.map((key) => [key, line[key] ?? null])),
      ...calculateLine(line, taxType),
      quotationId,
      sortOrder: index + 1,
    })),
    { transaction }
  );
};

/* ---------------- payment terms, scopes, terms ---------------- */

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

// Selected master dropdown options -> direct_quotation_scopes rows (name copied)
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
    return { ...delivery, warrantyStartsFromId: null, warrantyStartsFrom: null };
  }
  const option = await MasterDropdownValue.findByPk(delivery.warrantyStartsFromId, {
    attributes: ["id", "typeCode", "name"],
    transaction,
  });
  if (!option || option.typeCode !== MASTER_TYPE_CODES.WARRANTY_STARTS_FROM) {
    throw new HttpError(400, "The selected warranty starts from option was not found.");
  }
  return { ...delivery, warrantyStartsFrom: option.name };
};

// Replaces the payment terms, scopes and terms of a quotation
const replaceChildren = async (quotationId, grandTotal, { paymentTerms, scopeRows, terms }, transaction) => {
  const where = { quotationId };
  await Promise.all([
    DirectQuotationPaymentTerm.destroy({ where, transaction }),
    DirectQuotationScope.destroy({ where, transaction }),
    DirectQuotationTerm.destroy({ where, transaction }),
  ]);

  await DirectQuotationPaymentTerm.bulkCreate(buildPaymentRows(quotationId, grandTotal, paymentTerms), { transaction });
  if (scopeRows.length) {
    await DirectQuotationScope.bulkCreate(scopeRows.map((row) => ({ ...row, quotationId })), { transaction });
  }
  if (terms.length) {
    await DirectQuotationTerm.bulkCreate(
      terms.map((termText, index) => ({ quotationId, termNo: index + 1, termText })),
      { transaction }
    );
  }
};

/* ---------------- saving a quotation ---------------- */

// Everything saved for a quotation, worked out from the input:
// client details, GST type, lines, totals, delivery and scopes
const prepareQuotation = async (input, { companyId, client, current = null }, transaction) => {
  const [lines, companyStateCode, delivery, scopeRows] = [
    await buildLines(input.items, transaction),
    await companyStateCodeOf(companyId, transaction),
    await resolveWarrantyStart(input.delivery, transaction),
    await buildScopeRows(input, transaction),
  ];

  const siteAddress = input.siteAddress === undefined ? current?.siteAddress ?? null : input.siteAddress;
  const snapshot = clientSnapshot(client, siteAddress);
  // no state code for the client: treated as the company's state
  const taxType =
    snapshot.clientStateCode && snapshot.clientStateCode !== companyStateCode ? "INTER_STATE" : "INTRA_STATE";

  return {
    values: {
      ...snapshot,
      title: input.title,
      quotationDate: input.quotationDate,
      validUntil: input.validUntil,
      companyStateCode,
      taxType,
      ...totalsOf(lines, taxType),
      ...delivery,
      ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
    },
    lines,
    taxType,
    scopeRows,
  };
};

const saveContent = async (quotationId, prepared, input, transaction) => {
  await replaceLines(quotationId, prepared.lines, prepared.taxType, transaction);
  await replaceChildren(
    quotationId,
    prepared.values.grandTotal,
    { paymentTerms: input.paymentTerms, scopeRows: prepared.scopeRows, terms: input.terms },
    transaction
  );
};

// Next revision of source (DRAFT) with the given values; a SENT source becomes SUPERSEDED
const createRevisionRow = async (source, values, userId, transaction) => {
  const latest = await DirectQuotation.max("revision", { where: { quotationNo: source.quotationNo }, transaction });
  const revision = (Number(latest) || source.revision) + 1;

  const created = await DirectQuotation.create(
    {
      ...values,
      quotationNo: source.quotationNo,
      revision,
      quotationCode: `${source.quotationNo}-R${revision}`,
      previousQuotationId: source.id,
      companyId: source.companyId,
      status: "DRAFT",
      createdBy: userId,
    },
    { transaction }
  );

  if (SUPERSEDED_BY_REVISION.includes(source.status)) {
    await source.update({ status: "SUPERSEDED" }, { transaction });
  }
  return created;
};

/* ---------------- status checks ---------------- */

// SENT quotations whose validUntil has passed become EXPIRED
const expireOverdue = (where, transaction) =>
  DirectQuotation.update(
    { status: "EXPIRED" },
    { where: { ...where, status: "SENT", validUntil: { [Op.lt]: toISODate() } }, transaction }
  );

const findForUpdate = async (id, transaction) => {
  const quotation = await DirectQuotation.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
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
  const newer = await DirectQuotation.findOne({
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

// An ACCEPTED quotation is final and locked
const ensureNotAccepted = (quotation) => {
  if (quotation.status === "ACCEPTED") {
    throw new HttpError(
      400,
      `${quotation.quotationCode} is accepted. It is the final version and can't be edited or revised.`
    );
  }
};

// DRAFT -> SENT
const markSent = async (quotation, user, transaction) => {
  if (quotation.status !== "DRAFT") {
    throw new HttpError(400, `Only a draft quotation can be sent. ${quotation.quotationCode} is ${quotation.status.toLowerCase()}.`);
  }
  if (quotation.validUntil < toISODate()) {
    throw new HttpError(400, "The valid until date has passed. Update it before sending.");
  }

  const [terms, lineCount] = await Promise.all([
    DirectQuotationPaymentTerm.findAll({ where: { quotationId: quotation.id }, attributes: ["percent"], transaction }),
    DirectQuotationItem.count({ where: { quotationId: quotation.id }, transaction }),
  ]);
  if (!lineCount) throw new HttpError(400, "Add at least one item before sending.");
  const total = round2(terms.reduce((sum, term) => sum + Number(term.percent), 0));
  if (total !== 100) {
    throw new HttpError(400, `Payment milestones add up to ${total}%. They must total 100% before sending.`);
  }

  await quotation.update({ status: "SENT", sentAt: new Date(), sentBy: user.id }, { transaction });
  await logActivity(
    {
      entityType: "client",
      entityId: quotation.clientId,
      action: ACTIVITY_ACTIONS.QUOTATION_SENT,
      details: `Direct quotation ${quotation.quotationCode} sent`,
      metadata: { directQuotationId: quotation.id, quotationCode: quotation.quotationCode },
      userId: user?.id,
    },
    transaction
  );
};

/* ---------------- response ---------------- */

const USER_ATTRIBUTES = ["id", "name"];
const CLIENT_ATTRIBUTES = ["id", "clientCode", "name", "source", "status"];

// the live sales order against the quotation (accepted quotations only; it holds the client's PO)
const SALES_ORDER_INCLUDE = {
  model: SalesOrder,
  as: "salesOrder",
  attributes: ["id", "soNumber", "status", "clientPoNumber", "clientPoDate", "grandTotal"],
  where: { status: SalesOrder.LIVE_STATUSES },
  required: false,
};

const DETAIL_INCLUDE = [
  { model: Client, as: "client", attributes: CLIENT_ATTRIBUTES },
  SALES_ORDER_INCLUDE,
  { model: DirectQuotationItem, as: "items" },
  { model: DirectQuotationPaymentTerm, as: "paymentTerms" },
  { model: DirectQuotationScope, as: "scopes" },
  { model: DirectQuotationTerm, as: "terms" },
  { model: User, as: "creator", attributes: USER_ATTRIBUTES },
  { model: User, as: "sender", attributes: USER_ATTRIBUTES },
  { model: User, as: "accepter", attributes: USER_ATTRIBUTES },
  { model: User, as: "rejecter", attributes: USER_ATTRIBUTES },
];

const LIST_INCLUDE = [
  { model: Client, as: "client", attributes: CLIENT_ATTRIBUTES },
  { model: User, as: "creator", attributes: USER_ATTRIBUTES },
  SALES_ORDER_INCLUDE,
];

const findQuotationDetail = (id, transaction) =>
  DirectQuotation.findByPk(id, { include: DETAIL_INCLUDE, transaction });

const userRef = (user, id) => (user ? { id: user.id, name: user.name } : id ? { id } : null);
const bySortOrder = (a, b) => a.sortOrder - b.sortOrder || a.id - b.id;

// DB row -> API response
const formatQuotation = (quotation) => {
  const q = quotation.toJSON ? quotation.toJSON() : quotation;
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
    companyId: q.companyId,
    clientId: q.clientId,
    // the client now (code, source, status)
    client: q.client
      ? { id: q.client.id, clientCode: q.client.clientCode, name: q.client.name, source: q.client.source, status: q.client.status }
      : { id: q.clientId },
    // the client's details as quoted
    billTo: {
      name: q.clientName,
      legalName: q.clientLegalName,
      contactPerson: q.clientContactPerson,
      mobile: q.clientMobile,
      email: q.clientEmail,
      gstin: q.clientGstin,
      gstStatus: q.clientGstStatus,
      stateCode: q.clientStateCode,
      state: stateName(q.clientStateCode),
      billingAddress: q.clientBillingAddress,
    },
    siteAddress: q.siteAddress,
    // the live sales order against this quotation (with the client's PO details), or null
    salesOrder: q.salesOrder
      ? {
          id: q.salesOrder.id,
          soNumber: q.salesOrder.soNumber,
          status: q.salesOrder.status,
          clientPoNumber: q.salesOrder.clientPoNumber,
          clientPoDate: q.salesOrder.clientPoDate,
          grandTotal: round2(q.salesOrder.grandTotal),
        }
      : null,
    companyStateCode: q.companyStateCode,
    taxType: q.taxType,
    subTotal: round2(q.subTotal),
    cgstTotal: round2(q.cgstTotal),
    sgstTotal: round2(q.sgstTotal),
    igstTotal: round2(q.igstTotal),
    gstTotal: round2(q.gstTotal),
    grandTotal: round2(q.grandTotal),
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
    ...(q.items && {
      items: q.items
        .slice()
        .sort(bySortOrder)
        .map((item) => ({
          id: item.id,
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
          cgstAmount: round2(item.cgstAmount),
          sgstAmount: round2(item.sgstAmount),
          igstAmount: round2(item.igstAmount),
          gstAmount: round2(item.gstAmount),
          totalPrice: round2(item.totalPrice),
        })),
    }),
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

const respondWithDetail = async (res, statusCode, quotationId, message) => {
  const quotation = await findQuotationDetail(quotationId);
  return res.status(statusCode).json({
    success: true,
    message: typeof message === "function" ? message(quotation) : message,
    data: formatQuotation(quotation),
  });
};

/* ------------------------------------------------------------------ */
/* Clients for the form                                                */
/* ------------------------------------------------------------------ */

// GET /api/directQuotation/clients?companyId=&source=&searchTerm=
// Active clients of the company for the "Existing client" dropdown (prospect and direct ones)
exports.getClientOptions = async (req, res) => {
  try {
    const { searchTerm } = validateQueryParams(req.query);
    const { companyId, source } = req.query;

    const where = { companyId: Number(companyId), status: "ACTIVE" };
    if (source) where.source = source;
    if (searchTerm) {
      const like = `%${searchTerm}%`;
      where[Op.or] = [
        { clientCode: { [Op.like]: like } },
        { name: { [Op.like]: like } },
        { legalName: { [Op.like]: like } },
        { gstin: { [Op.like]: like } },
      ];
    }

    const clients = await Client.findAll({
      where,
      attributes: [
        "id", "clientCode", "name", "legalName", "contactPerson", "mobile", "email", "gstin",
        "gstStatus", "taxpayerType", "state", "stateCode", "billingAddress", "location", "source",
      ],
      order: [["name", "ASC"]],
      limit: 500,
    });

    return res.status(200).json({
      success: true,
      message: "Clients fetched successfully.",
      data: clients.map((client) => ({
        id: client.id,
        clientCode: client.clientCode,
        name: client.name,
        legalName: client.legalName,
        contactPerson: client.contactPerson,
        mobile: client.mobile,
        email: client.email,
        gstin: client.gstin,
        gstStatus: client.gstStatus,
        taxpayerType: client.taxpayerType,
        stateCode: clientStateCodeOf(client),
        billingAddress: client.billingAddress || client.location || null,
        source: client.source,
      })),
    });
  } catch (error) {
    return sendError(res, error, "Failed to get clients.", "Direct Quotation Clients Error");
  }
};

/* ------------------------------------------------------------------ */
/* Create / read                                                       */
/* ------------------------------------------------------------------ */

// POST /api/directQuotation/add
// body: { companyId, clientId | newClient, title, quotationDate, validUntil, siteAddress?, items,
//         paymentTerms, delivery?, scopeInclusionIds?, scopeExclusionIds?, termsAndConditions? | termsText?,
//         remarks?, send? }
exports.createQuotation = async (req, res) => {
  try {
    const input = readQuotationInput(req.body);
    checkQuotationInput(input);
    if (!input.clientId && !input.newClient) throw new HttpError(400, "Select a client or add a new client.");
    const companyId = Number(req.body.companyId);

    const id = await runInTransaction(async (transaction) => {
      const client = await resolveClient(input, { companyId, user: req.user }, transaction);
      const prepared = await prepareQuotation(input, { companyId, client }, transaction);
      const quotationNo = await nextQuotationNo(transaction);

      const quotation = await DirectQuotation.create(
        {
          ...prepared.values,
          remarks: input.remarks ?? null,
          quotationNo,
          revision: 1,
          quotationCode: `${quotationNo}-R1`,
          companyId,
          status: "DRAFT",
          createdBy: req.user.id,
        },
        { transaction }
      );
      await saveContent(quotation.id, prepared, input, transaction);
      if (input.send) await markSent(quotation, req.user, transaction);
      return quotation.id;
    });

    return respondWithDetail(
      res,
      201,
      id,
      (q) => `Quotation ${q.quotationCode} ${input.send ? "created and marked as sent" : "saved as draft"}.`
    );
  } catch (error) {
    return sendError(res, error, "Failed to create quotation.", "Create Direct Quotation Error");
  }
};

// only the newest revision of each quotation number
const LATEST_REVISION_ONLY = {
  [Op.notIn]: sequelize.literal(
    "(SELECT dq2.previousQuotationId FROM direct_quotations AS dq2 WHERE dq2.previousQuotationId IS NOT NULL)"
  ),
};

// List filters shared by /list and /summary (status is applied by /list only)
const listWhere = ({ companyId, clientId, fromDate, toDate, latestOnly }, searchTerm) => {
  const where = {};
  if (companyId) where.companyId = companyId;
  if (clientId) where.clientId = clientId;
  // quotation date range, e.g. "last 30 days" / "this month"
  if (fromDate || toDate) {
    where.quotationDate = {
      ...(fromDate ? { [Op.gte]: fromDate } : {}),
      ...(toDate ? { [Op.lte]: toDate } : {}),
    };
  }
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { quotationCode: { [Op.like]: like } },
      { title: { [Op.like]: like } },
      { clientName: { [Op.like]: like } },
      { clientContactPerson: { [Op.like]: like } },
      { clientGstin: { [Op.like]: like } },
    ];
  }
  if (latestOnly === "true") where.id = LATEST_REVISION_ONLY;
  return where;
};

// GET /api/directQuotation/list?companyId=&clientId=&status=&fromDate=&toDate=&latestOnly=&searchTerm=&page=&limit=
exports.listQuotations = async (req, res) => {
  try {
    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const { status } = req.query;

    await expireOverdue({});

    const where = listWhere(req.query, searchTerm);
    if (status) {
      where.status = { [Op.in]: String(status).split(",").map((value) => value.trim().toUpperCase()) };
    }

    const { rows, count } = await DirectQuotation.findAndCountAll({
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
    return sendError(res, error, "Failed to get quotations.", "List Direct Quotations Error");
  }
};

// GET /api/directQuotation/summary?companyId=&clientId=&fromDate=&toDate=&searchTerm=&expiringInDays=7
// Metric cards and status chip counts of the Quotations page (latest revision of each quotation):
// { total, byStatus: { DRAFT, SENT, ... }, acceptedValue, expiringSoon, expiringInDays }
exports.getSummary = async (req, res) => {
  try {
    const { searchTerm } = validateQueryParams(req.query);
    const expiringInDays = Number(req.query.expiringInDays) || 7;

    await expireOverdue({});

    const where = listWhere({ ...req.query, latestOnly: "true" }, searchTerm);
    const today = toISODate();

    const [byStatusRows, acceptedValue, expiringSoon] = await Promise.all([
      DirectQuotation.findAll({
        where,
        attributes: ["status", [sequelize.fn("COUNT", sequelize.col("id")), "count"]],
        group: ["status"],
        raw: true,
      }),
      DirectQuotation.sum("grandTotal", { where: { ...where, status: "ACCEPTED" } }),
      DirectQuotation.count({
        where: {
          ...where,
          status: "SENT",
          validUntil: { [Op.between]: [today, addDays(today, expiringInDays)] },
        },
      }),
    ]);

    const byStatus = Object.fromEntries(DirectQuotation.STATUSES.map((status) => [status, 0]));
    for (const row of byStatusRows) byStatus[row.status] = Number(row.count) || 0;

    return res.status(200).json({
      success: true,
      message: "Quotation summary fetched successfully.",
      data: {
        total: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
        byStatus,
        acceptedValue: round2(acceptedValue),
        expiringSoon,
        expiringInDays,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to get quotation summary.", "Direct Quotation Summary Error");
  }
};

// GET /api/directQuotation/getById/:id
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
    return sendError(res, error, "Failed to get quotation.", "Get Direct Quotation Error");
  }
};

// GET /api/directQuotation/revisions/:quotationNo   (R1, R2, R3 ... of one quotation)
exports.getQuotationRevisions = async (req, res) => {
  try {
    const { quotationNo } = req.params;
    await expireOverdue({ quotationNo });

    const revisions = await DirectQuotation.findAll({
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
    return sendError(res, error, "Failed to get quotation revisions.", "Get Direct Quotation Revisions Error");
  }
};

/* ------------------------------------------------------------------ */
/* Edit                                                                */
/* ------------------------------------------------------------------ */

// PUT /api/directQuotation/edit/:id   body: same as add, without companyId (client optional:
// left out = same client, with its current details)
// A DRAFT is changed in place. A SENT / REJECTED / EXPIRED / CANCELLED quotation is saved as
// its next revision (DRAFT); a SENT one becomes SUPERSEDED. ACCEPTED can't be edited.
exports.updateQuotation = async (req, res) => {
  try {
    const { id } = req.params;
    const input = readQuotationInput(req.body);
    checkQuotationInput(input);

    const result = await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      await expireIfOverdue(quotation, transaction);
      await ensureLatestRevision(quotation, transaction);
      ensureNotAccepted(quotation);
      if (quotation.status !== "DRAFT" && !REVISABLE_STATUSES.includes(quotation.status)) {
        throw new HttpError(400, `${quotation.quotationCode} is ${quotation.status.toLowerCase()} and can't be edited.`);
      }

      const client = await resolveClient(
        input,
        { companyId: quotation.companyId, user: req.user, currentClientId: quotation.clientId },
        transaction
      );
      const prepared = await prepareQuotation(
        input,
        { companyId: quotation.companyId, client, current: quotation },
        transaction
      );

      let target = quotation;
      if (quotation.status === "DRAFT") {
        await quotation.update(prepared.values, { transaction });
      } else {
        target = await createRevisionRow(
          quotation,
          { ...prepared.values, remarks: input.remarks === undefined ? quotation.remarks : input.remarks },
          req.user.id,
          transaction
        );
      }
      await saveContent(target.id, prepared, input, transaction);
      if (input.send) await markSent(target, req.user, transaction);
      return { id: target.id, revised: target.id !== quotation.id };
    });

    return respondWithDetail(res, result.revised ? 201 : 200, result.id, (q) => {
      const saved = result.revised ? `Saved as revision ${q.quotationCode}` : `Quotation ${q.quotationCode} updated`;
      return `${saved}${input.send ? " and marked as sent" : ""}.`;
    });
  } catch (error) {
    return sendError(res, error, "Failed to update quotation.", "Update Direct Quotation Error");
  }
};

/* ------------------------------------------------------------------ */
/* Status changes                                                      */
/* ------------------------------------------------------------------ */

// POST /api/directQuotation/:id/send   DRAFT -> SENT
exports.sendQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      await ensureLatestRevision(quotation, transaction);
      await markSent(quotation, req.user, transaction);
    });

    return respondWithDetail(res, 200, id, (q) => `Quotation ${q.quotationCode} marked as sent.`);
  } catch (error) {
    return sendError(res, error, "Failed to send quotation.", "Send Direct Quotation Error");
  }
};

// POST /api/directQuotation/:id/accept   SENT -> ACCEPTED   body: { remarks? }
exports.acceptQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      await expireIfOverdue(quotation, transaction);
      await ensureLatestRevision(quotation, transaction);

      if (quotation.status === "EXPIRED") {
        throw new HttpError(400, `${quotation.quotationCode} expired on ${quotation.validUntil}. Revise it to send a valid quotation.`);
      }
      if (quotation.status !== "SENT") {
        throw new HttpError(400, `Only a sent quotation can be accepted. ${quotation.quotationCode} is ${quotation.status.toLowerCase()}.`);
      }

      await quotation.update(
        {
          status: "ACCEPTED",
          acceptedAt: new Date(),
          acceptedBy: req.user.id,
          ...(req.body.remarks !== undefined ? { remarks: textOrNull(req.body.remarks) } : {}),
        },
        { transaction }
      );
      await logActivity(
        {
          entityType: "client",
          entityId: quotation.clientId,
          action: ACTIVITY_ACTIONS.QUOTATION_ACCEPTED,
          details: `Direct quotation ${quotation.quotationCode} accepted`,
          metadata: { directQuotationId: quotation.id, quotationCode: quotation.quotationCode },
          userId: req.user?.id,
        },
        transaction
      );
    });

    return respondWithDetail(res, 200, id, (q) => `Quotation ${q.quotationCode} accepted.`);
  } catch (error) {
    return sendError(res, error, "Failed to accept quotation.", "Accept Direct Quotation Error");
  }
};

// POST /api/directQuotation/:id/reject   SENT / EXPIRED -> REJECTED   body: { reason }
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
    });

    return respondWithDetail(res, 200, id, (q) => `Quotation ${q.quotationCode} rejected.`);
  } catch (error) {
    return sendError(res, error, "Failed to reject quotation.", "Reject Direct Quotation Error");
  }
};

// POST /api/directQuotation/:id/cancel   DRAFT / SENT -> CANCELLED   body: { remarks? }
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
    });

    return respondWithDetail(res, 200, id, (q) => `Quotation ${q.quotationCode} cancelled.`);
  } catch (error) {
    return sendError(res, error, "Failed to cancel quotation.", "Cancel Direct Quotation Error");
  }
};

// POST /api/directQuotation/:id/revise   body: { quotationDate?, validUntil? }
// Copies the latest revision into the next revision (DRAFT) as it is: same client details,
// lines, payment terms, scopes and terms. Without dates: today, with the same validity period.
exports.reviseQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    const newId = await runInTransaction(async (transaction) => {
      const source = await findForUpdate(id, transaction);
      await expireIfOverdue(source, transaction);
      await ensureLatestRevision(source, transaction);
      ensureNotAccepted(source);
      if (!REVISABLE_STATUSES.includes(source.status)) {
        throw new HttpError(
          400,
          source.status === "DRAFT"
            ? `${source.quotationCode} is a draft: edit it instead of revising.`
            : `${source.quotationCode} is ${source.status.toLowerCase()} and can't be revised.`
        );
      }

      const quotationDate = req.body.quotationDate || toISODate();
      const validUntil =
        req.body.validUntil ||
        addDays(quotationDate, Math.max(daysBetween(source.quotationDate, source.validUntil), 0));
      if (validUntil < quotationDate) throw new HttpError(400, "Valid until must be on or after the quotation date.");

      const copied = source.toJSON();
      [
        "id", "quotationNo", "revision", "quotationCode", "previousQuotationId", "status",
        "sentAt", "sentBy", "acceptedAt", "acceptedBy", "rejectedAt", "rejectedBy", "rejectedReason",
        "createdBy", "createdAt", "updatedAt",
      ].forEach((key) => delete copied[key]);

      const revision = await createRevisionRow(
        source,
        { ...copied, quotationDate, validUntil },
        req.user.id,
        transaction
      );

      const where = { quotationId: source.id };
      const pick = (row, omit = ["id", "quotationId", "createdAt", "updatedAt"]) => {
        const values = row.toJSON();
        omit.forEach((key) => delete values[key]);
        return { ...values, quotationId: revision.id };
      };
      const [items, paymentTerms, scopes, terms] = await Promise.all([
        DirectQuotationItem.findAll({ where, transaction }),
        DirectQuotationPaymentTerm.findAll({ where, transaction }),
        DirectQuotationScope.findAll({ where, transaction }),
        DirectQuotationTerm.findAll({ where, transaction }),
      ]);
      if (items.length) await DirectQuotationItem.bulkCreate(items.map((row) => pick(row)), { transaction });
      if (paymentTerms.length) await DirectQuotationPaymentTerm.bulkCreate(paymentTerms.map((row) => pick(row)), { transaction });
      if (scopes.length) await DirectQuotationScope.bulkCreate(scopes.map((row) => pick(row)), { transaction });
      if (terms.length) await DirectQuotationTerm.bulkCreate(terms.map((row) => pick(row)), { transaction });

      return revision.id;
    });

    return respondWithDetail(res, 201, newId, (q) => `Revision ${q.quotationCode} created as draft.`);
  } catch (error) {
    return sendError(res, error, "Failed to revise quotation.", "Revise Direct Quotation Error");
  }
};

// DELETE /api/directQuotation/delete/:id   (DRAFT only)
// Deleting a draft revision brings back the revision it replaced. A client added with the
// quotation stays (it may have other quotations later).
exports.deleteQuotation = async (req, res) => {
  try {
    const { id } = req.params;

    const deleted = await runInTransaction(async (transaction) => {
      const quotation = await findForUpdate(id, transaction);
      if (quotation.status !== "DRAFT") {
        throw new HttpError(400, `Only a draft quotation can be deleted. ${quotation.quotationCode} is ${quotation.status.toLowerCase()}.`);
      }

      if (quotation.previousQuotationId) {
        const previous = await DirectQuotation.findByPk(quotation.previousQuotationId, {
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

      // items, payment terms, scopes and terms are removed by ON DELETE CASCADE
      await quotation.destroy({ transaction });
      return { id: quotation.id, quotationCode: quotation.quotationCode };
    });

    return res.status(200).json({
      success: true,
      message: `Quotation ${deleted.quotationCode} deleted successfully.`,
      data: deleted,
    });
  } catch (error) {
    return sendError(res, error, "Failed to delete quotation.", "Delete Direct Quotation Error");
  }
};

