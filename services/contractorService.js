const { Op } = require("sequelize");
const { sequelize, Contractor, ContractorWorkOrder } = require("../models");

/*
 * Contractor master (like suppliers): companies we give installation work orders to.
 *  contractorCode: CON-0001 (running number)
 *  A contractor used on a work order can't be deleted: make it INACTIVE instead.
 */

const httpError = (status, message) => Object.assign(new Error(message), { status });
const textOrNull = (value) => {
  const text = value === undefined || value === null ? "" : String(value).trim();
  return text || null;
};

const FIELDS = [
  "name", "contactPerson", "phone", "email", "gstin", "stateCode", "pan", "addressLine1", "addressLine2",
  "city", "state", "pincode", "workType", "labourLicenceNo", "pfNo", "esicNo", "insuranceValidTill", "remarks",
];
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;

const readBody = (body, { partial = false } = {}) => {
  const data = {};
  FIELDS.forEach((key) => {
    if (!partial || body[key] !== undefined) data[key] = textOrNull(body[key]);
  });
  if ("name" in data && !data.name) throw httpError(400, "Contractor name is required.");
  if (data.gstin) {
    data.gstin = data.gstin.toUpperCase();
    if (!GSTIN_RE.test(data.gstin)) throw httpError(400, "Enter a valid 15-character GSTIN.");
    if (!data.stateCode) data.stateCode = data.gstin.slice(0, 2);
  }
  if (data.pan) {
    data.pan = data.pan.toUpperCase();
    if (!PAN_RE.test(data.pan)) throw httpError(400, "Enter a valid 10-character PAN.");
  }
  if (!partial || body.paymentTermsDays !== undefined) {
    // optional: empty means not agreed yet
    const days = body.paymentTermsDays === undefined || body.paymentTermsDays === null || body.paymentTermsDays === "" ? null : Number(body.paymentTermsDays);
    if (days !== null && (!Number.isInteger(days) || days < 0 || days > 365)) throw httpError(400, "Payment terms must be 0 to 365 days.");
    data.paymentTermsDays = days;
  }
  if (!partial || body.status !== undefined) {
    const status = body.status || "ACTIVE";
    if (!["ACTIVE", "INACTIVE"].includes(status)) throw httpError(400, "Invalid status.");
    data.status = status;
  }
  return data;
};

const nextCode = async (transaction) => {
  const last = await Contractor.findOne({
    attributes: ["contractorCode"],
    order: [["id", "DESC"]],
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  const lastNo = last ? Number(String(last.contractorCode).replace(/\D/g, "")) || 0 : 0;
  return `CON-${String(lastNo + 1).padStart(4, "0")}`;
};

// ?status= &search= &page= &limit= (limit=all → every row)
// Contractors are shared by every company: one contractor is available for work orders of any company.
exports.list = async ({ status, search, page = 1, limit = 10 } = {}) => {
  const where = {};
  if (status) where.status = status;
  const term = String(search || "").trim();
  if (term) {
    where[Op.or] = ["name", "contractorCode", "contactPerson", "phone", "gstin", "city"].map((key) => ({
      [key]: { [Op.like]: `%${term}%` },
    }));
  }
  const all = String(limit) === "all";
  const perPage = all ? undefined : Math.min(Math.max(Number(limit) || 10, 1), 100);
  const current = Math.max(Number(page) || 1, 1);
  const { rows, count } = await Contractor.findAndCountAll({
    where,
    order: [["name", "ASC"], ["id", "ASC"]],
    ...(all ? {} : { limit: perPage, offset: (current - 1) * perPage }),
  });
  return {
    data: rows,
    pagination: {
      totalItems: count,
      totalPages: all ? 1 : Math.max(Math.ceil(count / perPage), 1),
      currentPage: all ? 1 : current,
      itemsPerPage: all ? count : perPage,
    },
  };
};

exports.getById = async (id) => {
  const contractor = await Contractor.findByPk(id);
  if (!contractor) throw httpError(404, "Contractor not found.");
  return contractor;
};

exports.create = (body, userId) =>
  sequelize.transaction(async (transaction) => {
    const data = readBody(body);
    const contractor = await Contractor.create(
      {
        ...data,
        companyId: null, // shared by every company
        contractorCode: await nextCode(transaction),
        createdBy: userId,
        updatedBy: userId,
      },
      { transaction }
    );
    return contractor;
  });

exports.update = (id, body, userId) =>
  sequelize.transaction(async (transaction) => {
    const contractor = await Contractor.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!contractor) throw httpError(404, "Contractor not found.");
    await contractor.update({ ...readBody(body, { partial: true }), updatedBy: userId }, { transaction });
    return contractor;
  });

exports.remove = (id) =>
  sequelize.transaction(async (transaction) => {
    const contractor = await Contractor.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!contractor) throw httpError(404, "Contractor not found.");
    const used = await ContractorWorkOrder.count({ where: { contractorId: contractor.id }, transaction });
    if (used) throw httpError(409, "This contractor is used on contractor work orders. Make it Inactive instead.");
    await contractor.destroy({ transaction });
    return contractor.id;
  });
