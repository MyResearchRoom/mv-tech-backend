const { Op } = require("sequelize");
const { sequelize, Warehouse, Project } = require("../models");
const { httpError } = require("../utils/httpError");

const DEFAULT_WAREHOUSES = [
  { name: "Main Store", code: "MAIN", type: "MAIN", isDefault: true },
  { name: "Rejected / Quarantine", code: "REJECTED", type: "REJECTED", isDefault: true },
];

/**
 * Ensures every company has at least one default MAIN and one default REJECTED warehouse.
 * Idempotent and safe under concurrent calls.
 */
const ensureDefaultWarehouses = async (companyId, userId = null, transaction = null) => {
  const existing = await Warehouse.findAll({
    where: { companyId, code: { [Op.in]: ["MAIN", "REJECTED"] } },
    transaction,
  });
  const byCode = new Map(existing.map((w) => [w.code.toUpperCase(), w]));

  for (const def of DEFAULT_WAREHOUSES) {
    if (!byCode.has(def.code)) {
      try {
        const created = await Warehouse.create(
          {
            companyId,
            name: def.name,
            code: def.code,
            type: def.type,
            isDefault: def.isDefault,
            status: "ACTIVE",
            createdBy: userId,
            updatedBy: userId,
          },
          { transaction }
        );
        byCode.set(def.code, created);
      } catch (error) {
        if (error.name !== "SequelizeUniqueConstraintError") throw error;
      }
    }
  }
  return Array.from(byCode.values());
};

const listWarehouses = async (companyId, { type, status, searchTerm } = {}) => {
  await ensureDefaultWarehouses(companyId);

  const where = { companyId };
  if (type && type !== "all") where.type = type;
  if (status && status !== "all") where.status = status;
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [{ name: { [Op.like]: like } }, { code: { [Op.like]: like } }];
  }

  return Warehouse.findAll({
    where,
    include: [
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
    ],
    order: [
      ["isDefault", "DESC"],
      ["type", "ASC"],
      ["name", "ASC"],
    ],
  });
};

const createWarehouse = async (companyId, data, user) =>
  sequelize.transaction(async (transaction) => {
    await ensureDefaultWarehouses(companyId, user.id, transaction);

    if (data.projectId) {
      const project = await Project.findOne({
        where: { id: data.projectId, companyId },
        attributes: ["id"],
        transaction,
      });
      if (!project) throw httpError(400, "Selected project does not belong to this company.");
    }

    const code = String(data.code).trim().toUpperCase();
    const existing = await Warehouse.findOne({ where: { companyId, code }, transaction });
    if (existing) {
      throw httpError(409, `Warehouse code "${code}" already exists for this company.`);
    }

    if (data.isDefault) {
      await Warehouse.update(
        { isDefault: false },
        { where: { companyId, type: data.type || "MAIN" }, transaction }
      );
    }

    return Warehouse.create(
      {
        companyId,
        name: String(data.name).trim(),
        code,
        type: data.type || "MAIN",
        projectId: data.projectId || null,
        address: data.address ? String(data.address).trim() : null,
        isDefault: Boolean(data.isDefault),
        status: data.status || "ACTIVE",
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );
  });

const updateWarehouse = async (companyId, id, data, user) =>
  sequelize.transaction(async (transaction) => {
    const warehouse = await Warehouse.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!warehouse) throw httpError(404, "Warehouse not found.");

    if (data.projectId !== undefined && data.projectId !== null) {
      const project = await Project.findOne({
        where: { id: data.projectId, companyId },
        attributes: ["id"],
        transaction,
      });
      if (!project) throw httpError(400, "Selected project does not belong to this company.");
    }

    if (data.code !== undefined) {
      const code = String(data.code).trim().toUpperCase();
      const dup = await Warehouse.findOne({
        where: { companyId, code, id: { [Op.ne]: id } },
        transaction,
      });
      if (dup) throw httpError(409, `Warehouse code "${code}" already exists for this company.`);
      warehouse.code = code;
    }

    if (data.name !== undefined) warehouse.name = String(data.name).trim();
    if (data.type !== undefined) warehouse.type = data.type;
    if (data.projectId !== undefined) warehouse.projectId = data.projectId || null;
    if (data.address !== undefined) warehouse.address = data.address ? String(data.address).trim() : null;
    if (data.status !== undefined) {
      if (warehouse.isDefault && data.status === "INACTIVE") {
        throw httpError(409, "A default warehouse cannot be deactivated.");
      }
      warehouse.status = data.status;
    }
    if (data.isDefault !== undefined) {
      if (data.isDefault) {
        await Warehouse.update(
          { isDefault: false },
          { where: { companyId, type: warehouse.type, id: { [Op.ne]: id } }, transaction }
        );
      }
      warehouse.isDefault = Boolean(data.isDefault);
    }

    warehouse.updatedBy = user.id;
    await warehouse.save({ transaction });
    return warehouse;
  });

module.exports = {
  ensureDefaultWarehouses,
  listWarehouses,
  createWarehouse,
  updateWarehouse,
};
