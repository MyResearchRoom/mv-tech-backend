const { Op } = require("sequelize");
const { sequelize, Supplier } = require("../models");
const { httpError } = require("../utils/httpError");
const { extractStateCodeFromGstin } = require("../utils/gstCalc");

const nextSupplierCode = async (transaction) => {
  const last = await Supplier.findOne({
    where: { supplierCode: { [Op.like]: "SUP-%" } },
    attributes: ["supplierCode"],
    order: [[sequelize.literal("CAST(SUBSTRING_INDEX(supplier_code, '-', -1) AS UNSIGNED)"), "DESC"]],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  const lastNo = last ? parseInt(last.supplierCode.split("-").pop(), 10) || 0 : 0;
  return `SUP-${String(lastNo + 1).padStart(4, "0")}`;
};

const listSuppliers = async ({ searchTerm = "", status, page = 1, limit = 10, isAll = false } = {}) => {
  const where = {};
  if (status && status !== "all") where.status = status;
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { name: { [Op.like]: like } },
      { supplierCode: { [Op.like]: like } },
      { gstin: { [Op.like]: like } },
      { contactPerson: { [Op.like]: like } },
      { phone: { [Op.like]: like } },
      { email: { [Op.like]: like } },
    ];
  }

  const opts = {
    where,
    order: [["createdAt", "DESC"], ["id", "DESC"]],
  };
  if (!isAll) {
    opts.limit = Number(limit);
    opts.offset = (Number(page) - 1) * Number(limit);
  }

  const { rows, count } = await Supplier.findAndCountAll(opts);
  return {
    data: rows,
    pagination: {
      totalRecords: count,
      totalPages: isAll ? (count > 0 ? 1 : 0) : Math.ceil(count / limit),
      currentPage: isAll ? 1 : page,
      itemsPerPage: isAll ? count : limit,
      isAll,
    },
  };
};

const getSupplierById = async (id) => {
  const supplier = await Supplier.findByPk(id);
  if (!supplier) throw httpError(404, "Supplier not found.");
  return supplier;
};

const createSupplier = async (data, user) =>
  sequelize.transaction(async (transaction) => {
    const gstin = data.gstin ? String(data.gstin).trim().toUpperCase() : null;
    if (gstin) {
      const dup = await Supplier.findOne({ where: { gstin }, transaction });
      if (dup) throw httpError(409, `A supplier with GSTIN "${gstin}" already exists.`);
    }

    const supplierCode = await nextSupplierCode(transaction);
    const derivedStateCode = data.stateCode
      ? String(data.stateCode).trim()
      : extractStateCodeFromGstin(gstin);

    return Supplier.create(
      {
        supplierCode,
        name: String(data.name).trim(),
        contactPerson: data.contactPerson ? String(data.contactPerson).trim() : null,
        phone: data.phone ? String(data.phone).trim() : null,
        email: data.email ? String(data.email).trim() : null,
        gstin,
        stateCode: derivedStateCode || null,
        pan: data.pan ? String(data.pan).trim().toUpperCase() : null,
        addressLine1: data.addressLine1 ? String(data.addressLine1).trim() : null,
        addressLine2: data.addressLine2 ? String(data.addressLine2).trim() : null,
        city: data.city ? String(data.city).trim() : null,
        state: data.state ? String(data.state).trim() : null,
        pincode: data.pincode ? String(data.pincode).trim() : null,
        paymentTermsDays: data.paymentTermsDays !== undefined ? Number(data.paymentTermsDays) : 30,
        status: data.status || "ACTIVE",
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );
  });

const updateSupplier = async (id, data, user) =>
  sequelize.transaction(async (transaction) => {
    const supplier = await Supplier.findOne({
      where: { id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!supplier) throw httpError(404, "Supplier not found.");

    if (data.gstin !== undefined) {
      const gstin = data.gstin ? String(data.gstin).trim().toUpperCase() : null;
      if (gstin && gstin !== supplier.gstin) {
        const dup = await Supplier.findOne({
          where: { gstin, id: { [Op.ne]: id } },
          transaction,
        });
        if (dup) throw httpError(409, `A supplier with GSTIN "${gstin}" already exists.`);
      }
      supplier.gstin = gstin;
      if (!data.stateCode) {
        supplier.stateCode = extractStateCodeFromGstin(gstin) || supplier.stateCode;
      }
    }

    const stringFields = [
      "name",
      "contactPerson",
      "phone",
      "email",
      "stateCode",
      "addressLine1",
      "addressLine2",
      "city",
      "state",
      "pincode",
    ];
    for (const f of stringFields) {
      if (Object.prototype.hasOwnProperty.call(data, f)) {
        supplier[f] = data[f] ? String(data[f]).trim() : null;
      }
    }
    if (Object.prototype.hasOwnProperty.call(data, "pan")) {
      supplier.pan = data.pan ? String(data.pan).trim().toUpperCase() : null;
    }
    if (Object.prototype.hasOwnProperty.call(data, "paymentTermsDays")) {
      supplier.paymentTermsDays = Number(data.paymentTermsDays);
    }
    if (Object.prototype.hasOwnProperty.call(data, "status")) {
      supplier.status = data.status;
    }

    supplier.updatedBy = user.id;
    await supplier.save({ transaction });
    return supplier;
  });

const deleteOrDeactivateSupplier = async (id, user) =>
  sequelize.transaction(async (transaction) => {
    const supplier = await Supplier.findOne({
      where: { id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!supplier) throw httpError(404, "Supplier not found.");

    // Check references in POs/GRNs/Invoices if those tables exist
    const { PurchaseOrder, Grn, PurchaseInvoice } = sequelize.models;
    const refCounts = await Promise.all([
      PurchaseOrder ? PurchaseOrder.count({ where: { supplierId: id }, transaction }) : 0,
      Grn ? Grn.count({ where: { supplierId: id }, transaction }) : 0,
      PurchaseInvoice ? PurchaseInvoice.count({ where: { supplierId: id }, transaction }) : 0,
    ]);
    const isReferenced = refCounts.some((c) => c > 0);

    if (isReferenced) {
      supplier.status = "INACTIVE";
      supplier.updatedBy = user.id;
      await supplier.save({ transaction });
      return { deactivated: true, supplier };
    }

    await supplier.destroy({ transaction });
    return { deactivated: false, supplier };
  });

module.exports = {
  listSuppliers,
  getSupplierById,
  createSupplier,
  updateSupplier,
  deleteOrDeactivateSupplier,
};
