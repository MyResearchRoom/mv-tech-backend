const { Op, fn, col } = require("sequelize");
const models = require("../models");
const { httpError } = require("../utils/httpError");

const { DocumentSequence } = models;

const ALLOWED_DOC_TYPES = ["PR", "PO", "GRN", "PRT", "PINV", "DN", "MI", "DC"];

/**
 * Tables that store numbers in the "<DOC_TYPE>-<FY>-<NNNN>" format. Used to keep the
 * counter from ever falling behind numbers that already exist (e.g. after the
 * document_sequences table was reset, truncated or a DB was restored without it).
 */
const DOC_NUMBER_SOURCES = {
  PR: { model: "PurchaseRequisition", attr: "prNumber" },
  PO: { model: "PurchaseOrder", attr: "poNumber" },
  GRN: { model: "Grn", attr: "grnNumber" },
  PRT: { model: "PurchaseReturn", attr: "returnNumber" },
  PINV: { model: "PurchaseInvoice", attr: "invoiceNumber" },
  DN: { model: "DebitNote", attr: "dnNumber" },
  MI: { model: "MaterialIssue", attr: "issueNumber" },
};

/** Highest numeric suffix already used for docType/company/FY, or 0. */
const getMaxExistingNumber = async (docType, companyId, financialYear, transaction) => {
  const source = DOC_NUMBER_SOURCES[docType];
  const Model = source && models[source.model];
  if (!Model) return 0;

  const field = Model.rawAttributes[source.attr]?.field || source.attr;
  const prefix = `${docType}-${financialYear}-`;
  const row = await Model.findOne({
    where: { companyId, [source.attr]: { [Op.like]: `${prefix}%` } },
    attributes: [source.attr],
    order: [
      [fn("LENGTH", col(field)), "DESC"],
      [source.attr, "DESC"],
    ],
    paranoid: false,
    transaction,
  });
  if (!row) return 0;
  const n = parseInt(String(row[source.attr]).slice(prefix.length), 10);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Returns India (IST) current financial year string e.g. "2026-27" (April to March).
 */
const getIndianFinancialYear = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);

  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}-${endYearShort}`;
};

const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

/**
 * Generates the next sequential raw counter & financial year inside an active DB transaction.
 */
const nextSequence = async (docType, companyId, transaction, date = new Date()) => {
  if (!transaction) {
    throw new Error("documentNumberService.next must be called inside a Sequelize transaction.");
  }
  if (!ALLOWED_DOC_TYPES.includes(docType)) {
    throw httpError(400, `Unsupported document type: ${docType}`);
  }
  if (!companyId) {
    throw httpError(400, "companyId is required to generate a document number.");
  }

  const financialYear = getIndianFinancialYear(date);

  let seq = await DocumentSequence.findOne({
    where: { companyId, docType, financialYear },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!seq) {
    try {
      seq = await DocumentSequence.create(
        { companyId, docType, financialYear, lastNumber: 0 },
        { transaction }
      );
      // Re-fetch with row lock
      seq = await DocumentSequence.findByPk(seq.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
    } catch (error) {
      if (error.name === "SequelizeUniqueConstraintError") {
        seq = await DocumentSequence.findOne({
          where: { companyId, docType, financialYear },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
      } else {
        throw error;
      }
    }
  }

  // Row lock on seq is held, so this read + bump is serialized per docType/company/FY.
  const maxExisting = await getMaxExistingNumber(docType, companyId, financialYear, transaction);
  const nextNumber = Math.max(Number(seq.lastNumber || 0), maxExisting) + 1;
  seq.lastNumber = nextNumber;
  await seq.save({ transaction });

  return { financialYear, nextNumber };
};

/**
 * Generates the next sequential document number inside an active DB transaction.
 * Format: <DOC_TYPE>-<FY>-<0001> e.g. PO-2026-27-0001
 */
const next = async (docType, companyId, transaction, date = new Date()) => {
  const { financialYear, nextNumber } = await nextSequence(docType, companyId, transaction, date);
  return `${docType}-${financialYear}-${String(nextNumber).padStart(4, "0")}`;
};

/**
 * Generates Delivery Challan number matching company DC format: DC/<00001>/<FY short> e.g. DC/00001/26-27
 */
const nextDeliveryChallan = async (companyId, transaction, date = new Date()) => {
  const { financialYear, nextNumber } = await nextSequence("DC", companyId, transaction, date);
  const fyShort = `${financialYear.slice(2, 4)}-${financialYear.slice(5, 7)}`;
  return `DC/${String(nextNumber).padStart(5, "0")}/${fyShort}`;
};

module.exports = {
  ALLOWED_DOC_TYPES,
  getIndianFinancialYear,
  todayIST,
  next,
  nextDeliveryChallan,
};
