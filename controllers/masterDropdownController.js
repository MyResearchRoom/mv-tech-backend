const { Op } = require("sequelize");
const { matchedData } = require("express-validator");
const db = require("../models");
const { MASTER_TYPE_CODES } = require("../utils/constants");
const { validateQueryParams } = require("../utils/validateQueryParams");
const { MASTER_FIELDS, masterUsageByTypeCode } = require("../utils/masterDropdownFields");

const { MasterDropdownValue } = db;

// Built from utils/masterDropdownFields.js so the list lives in one place.
const MASTER_TYPE_USAGE = masterUsageByTypeCode();

const CREATOR_INCLUDE = {
  association: "creator",
  attributes: ["id", "name", "email"],
  required: false,
};

const isUniqueError = (error) =>
  error.name === "SequelizeUniqueConstraintError" ||
  error.parent?.code === "ER_DUP_ENTRY";

const countUsage = async (masterValue, transaction) => {
  const usages = MASTER_TYPE_USAGE[masterValue.typeCode] || [];
  let total = 0;
  for (const [modelName, column] of usages) {
    total += await db[modelName].count({
      where: { [column]: masterValue.id },
      transaction,
    });
  }
  return total;
};

exports.getMasterTypeCodes = async (req, res) => {
  return res.status(200).json({
    success: true,
    message: "Master type codes fetched successfully.",
    data: Object.values(MASTER_TYPE_CODES),
  });
};

exports.addMasterDropdownValue = async (req, res) => {
  const { typeCode, name, description } = matchedData(req, { locations: ["body"] });

  try {
    const value = await MasterDropdownValue.create({
      typeCode,
      name,
      description: description || null,
      createdBy: req.user.id,
    });

    return res.status(201).json({
      success: true,
      message: "Master dropdown value added successfully.",
      data: value,
    });
  } catch (error) {
    if (isUniqueError(error)) {
      return res.status(409).json({
        success: false,
        message: `"${name}" already exists for ${typeCode}.`,
      });
    }

    console.error("Add Master Dropdown Value Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to add master dropdown value.",
    });
  }
};

// GET ?typeCode=ITEM_CATEGORY&searchTerm=&page=&limit=  (limit=all for dropdowns)
exports.getAllMasterDropdownValues = async (req, res) => {
  try {
    const { page, limit, offset, searchTerm, isAll } = validateQueryParams(req.query);
    const { typeCode } = matchedData(req, { locations: ["query"] });
    const where = {};

    if (typeCode) {
      where.typeCode = typeCode;
    }

    if (searchTerm) {
      const like = `%${searchTerm}%`;
      where[Op.or] = [
        { name: { [Op.like]: like } },
        { description: { [Op.like]: like } },
      ];
    }

    const queryOptions = {
      where,
      include: [CREATOR_INCLUDE],
      order: typeCode
        ? [["name", "ASC"]]
        : [["typeCode", "ASC"], ["name", "ASC"]],
    };

    if (!isAll) {
      queryOptions.limit = limit;
      queryOptions.offset = offset;
    }

    const { rows, count } = await MasterDropdownValue.findAndCountAll(queryOptions);

    return res.status(200).json({
      success: true,
      message: "Master dropdown values fetched successfully.",
      data: rows,
      pagination: {
        totalRecords: count,
        totalPages: isAll ? (count > 0 ? 1 : 0) : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    console.error("Get All Master Dropdown Values Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get master dropdown values.",
    });
  }
};

exports.getMasterDropdownValueById = async (req, res) => {
  try {
    const value = await MasterDropdownValue.findByPk(req.params.id, {
      include: [CREATOR_INCLUDE],
    });

    if (!value) {
      return res.status(404).json({
        success: false,
        message: "Master dropdown value not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Master dropdown value fetched successfully.",
      data: value,
    });
  } catch (error) {
    console.error("Get Master Dropdown Value Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get master dropdown value.",
    });
  }
};

exports.updateMasterDropdownValue = async (req, res) => {
  const data = matchedData(req, { locations: ["body"] });

  try {
    const value = await db.sequelize.transaction(async (transaction) => {
      const record = await MasterDropdownValue.findByPk(req.params.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!record) return null;

      if (record.isSystem && data.name !== undefined && data.name !== record.name) {
        throw Object.assign(
          new Error(`"${record.name}" is a system value and can't be renamed. You can still change its description.`),
          { statusCode: 403 }
        );
      }

      const updates = {};
      if (data.name !== undefined) updates.name = data.name;
      if (data.description !== undefined) updates.description = data.description || null;

      const renamed = updates.name !== undefined && updates.name !== record.name;
      await record.update(updates, { transaction });

      // Keep the copied text column in other tables in sync with the new name.
      if (renamed) {
        for (const [modelName, fields] of Object.entries(MASTER_FIELDS)) {
          for (const f of fields.filter((field) => field.typeCode === record.typeCode)) {
            await db[modelName].update(
              { [f.textField]: record.name },
              { where: { [f.idField]: record.id }, transaction, hooks: false }
            );
          }
        }
      }
      return record;
    });

    if (!value) {
      return res.status(404).json({
        success: false,
        message: "Master dropdown value not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Master dropdown value updated successfully.",
      data: value,
    });
  } catch (error) {
    if (error.statusCode === 403) {
      return res.status(403).json({ success: false, message: error.message });
    }

    if (isUniqueError(error)) {
      return res.status(409).json({
        success: false,
        message: `"${data.name}" already exists for this type.`,
      });
    }

    console.error("Update Master Dropdown Value Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update master dropdown value.",
    });
  }
};

exports.deleteMasterDropdownValue = async (req, res) => {
  try {
    const result = await db.sequelize.transaction(async (transaction) => {
      const value = await MasterDropdownValue.findByPk(req.params.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!value) return { status: 404 };

      if (value.isSystem) return { status: 403, name: value.name };

      const usageCount = await countUsage(value, transaction);
      if (usageCount > 0) return { status: 409, usageCount };

      await value.destroy({ transaction });
      return { status: 200, id: value.id };
    });

    if (result.status === 404) {
      return res.status(404).json({
        success: false,
        message: "Master dropdown value not found.",
      });
    }

    if (result.status === 403) {
      return res.status(403).json({
        success: false,
        message: `"${result.name}" is a system value and can't be deleted.`,
      });
    }

    if (result.status === 409) {
      return res.status(409).json({
        success: false,
        message: `This value cannot be deleted because it is used in ${result.usageCount} record(s).`,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Master dropdown value deleted successfully.",
      data: { id: result.id },
    });
  } catch (error) {
    console.error("Delete Master Dropdown Value Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete master dropdown value.",
    });
  }
};
