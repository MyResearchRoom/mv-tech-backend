const { Role } = require("../models");
const { Op } = require("sequelize");
const { validateQueryParams } = require("../utils/validateQueryParams");
const { parsePositiveInteger } = require("../utils/getPositiveInteger");
const {
  ADMIN,
  DESIGN_HEAD,
  INVENTORY_MANAGER,
  PROJECT_MANAGER,
  ACCOUNT_MANAGER,
  CLIENT_MANAGER,
} = require("../utils/constants");


const normalizeRoleName = (value) =>
  typeof value === "string"
    ? value.trim().replace(/\s+/g, "_").toUpperCase()
    : "";

// Built-in roles can't be renamed: the code checks them by name (e.g. ADMIN-only
// routes in authMiddleware), so renaming ADMIN would lock every admin out.
const BUILT_IN_ROLE_NAMES = new Set(
  [ADMIN, DESIGN_HEAD, INVENTORY_MANAGER, PROJECT_MANAGER, ACCOUNT_MANAGER, CLIENT_MANAGER]
    .map((name) => name.trim().replace(/[\s_]+/g, "_").toUpperCase())
);
const isBuiltInRole = (name) =>
  BUILT_IN_ROLE_NAMES.has(String(name || "").trim().replace(/[\s_]+/g, "_").toUpperCase());

exports.addRole = async (req, res) => {
  try {
    const name = normalizeRoleName(req.body?.name);

    if (!name) {
      return res.status(400).json({
        success: false,
        message: "Role name is required.",
      });
    }

    const role = await Role.create({ name });

    return res.status(201).json({
      success: true,
      message: "Role created successfully.",
      data: {
        id: role.id,
        name: role.name,
      },
    });
  } catch (error) {
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: "A role with this name already exists.",
      });
    }

    if (error.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: "Role details are invalid.",
        errors: error.errors.map((validationError) => validationError.message),
      });
    }

    if (error.name === "SequelizeDatabaseError" && error.parent?.code === "ER_DATA_TOO_LONG") {
      return res.status(400).json({
        success: false,
        message: "Role name must be 50 characters or fewer.",
      });
    }

    console.error("Add Role Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create role.",
    });
  }
};

exports.getAllRoles = async (req, res) => {
  try {
    const { limit, offset, searchTerm, isAll } = validateQueryParams(req.query);

    const whereClause = {};

    if (searchTerm) {
      whereClause.name = { [Op.like]: `%${normalizeRoleName(searchTerm)}%` };
    }

    const queryOptions = {
      where: whereClause,
      attributes: ["id", "name", "createdAt", "updatedAt"],
      order: [["createdAt", "DESC"]],
    };

    if (!isAll) {
      queryOptions.limit = limit;
      queryOptions.offset = offset;
    }

    const { rows, count } = await Role.findAndCountAll(queryOptions);

    return res.status(200).json({
      success: true,
      message: "Roles fetched successfully.",
      data: rows.map((role) => role.toJSON()),
    });
  } catch (error) {
    console.error("Get All Roles Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get roles.",
    });
  }
};

exports.getRoleById = async (req, res) => {
  const roleId = parsePositiveInteger(req.params.id, null);
  if (roleId === null) {
    return res.status(400).json({
      success: false,
      message: "Role ID must be a positive integer.",
    });
  }

  try {
    const role = await Role.findByPk(roleId, {
      attributes: ["id", "name", "createdAt", "updatedAt"],
    });

    if (!role) {
      return res.status(404).json({
        success: false,
        message: "Role not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Role fetched successfully.",
      data: role,
    });
  } catch (error) {
    console.error("Get Role By ID Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get role.",
    });
  }
};

exports.updateRole = async (req, res) => {
  const roleId = parsePositiveInteger(req.params.id, null);
  if (roleId === null) {
    return res.status(400).json({
      success: false,
      message: "Role ID must be a positive integer.",
    });
  }

  const name = normalizeRoleName(req.body?.name);
  if (!name) {
    return res.status(400).json({
      success: false,
      message: "Role name is required.",
    });
  }

  try {
    const role = await Role.findByPk(roleId);

    if (!role) {
      return res.status(404).json({
        success: false,
        message: "Role not found.",
      });
    }

    if (name === role.name) {
      return res.status(200).json({
        success: true,
        message: "Role updated successfully.",
        data: { id: role.id, name: role.name },
      });
    }

    if (isBuiltInRole(role.name)) {
      return res.status(403).json({
        success: false,
        message: `${role.name} is a built-in role and can't be renamed.`,
      });
    }

    if (isBuiltInRole(name)) {
      return res.status(409).json({
        success: false,
        message: `${name} is a built-in role name. Please choose another name.`,
      });
    }

    await role.update({ name });

    return res.status(200).json({
      success: true,
      message: "Role updated successfully.",
      data: { id: role.id, name: role.name },
    });
  } catch (error) {
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: "A role with this name already exists.",
      });
    }

    if (error.name === "SequelizeValidationError") {
      return res.status(400).json({
        success: false,
        message: "Role details are invalid.",
        errors: error.errors.map((validationError) => validationError.message),
      });
    }

    if (error.name === "SequelizeDatabaseError" && error.parent?.code === "ER_DATA_TOO_LONG") {
      return res.status(400).json({
        success: false,
        message: "Role name must be 50 characters or fewer.",
      });
    }

    console.error("Update Role Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update role.",
    });
  }
};

exports.deleteRole = async (req, res) => {
  const roleId = parsePositiveInteger(req.params.id, null);
  if (roleId === null) {
    return res.status(400).json({
      success: false,
      message: "Role ID must be a positive integer.",
    });
  }

  try {
    const role = await Role.findByPk(roleId);

    if (!role) {
      return res.status(404).json({
        success: false,
        message: "Role not found.",
      });
    }

    await role.destroy();

    return res.status(200).json({
      success: true,
      message: `Role ${role.name} deleted successfully.`,
      data: { id: role.id },
    });
  } catch (error) {
    if (
      error.name === "SequelizeForeignKeyConstraintError" ||
      error.parent?.code === "ER_ROW_IS_REFERENCED_2"
    ) {
      return res.status(409).json({
        success: false,
        message: "This role is assigned to users and cannot be deleted.",
      });
    }

    console.error("Delete Role Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete role.",
    });
  }
};

// Public: role list for the login dropdown (only id and name, no login needed)
exports.getLoginRoles = async (req, res) => {
  try {
    const roles = await Role.findAll({
      attributes: ["id", "name"],
      order: [["name", "ASC"]],
    });

    return res.status(200).json({
      success: true,
      message: "Roles fetched successfully.",
      data: roles,
    });
  } catch (error) {
    console.error("Get Login Roles Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get roles.",
    });
  }
};
