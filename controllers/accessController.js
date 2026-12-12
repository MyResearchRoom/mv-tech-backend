const { Op } = require("sequelize");
const { User, Module, UserModuleAccess, sequelize } = require("../models");
const { parsePositiveInteger } = require("../utils/getPositiveInteger");
const { isAdminUser, buildAccessPayload } = require("../utils/accessControl");

const ASSIGNABLE_MODULES_QUERY = {
  where: { active: true, isAssignable: true },
  attributes: ["id", "key", "name", "path", "sortOrder"],
  order: [["sortOrder", "ASC"], ["id", "ASC"]],
};

const findEmployee = (userId, transaction) =>
  User.findByPk(userId, {
    attributes: ["id", "name", "role", "roleId"],
    include: [{ association: "roleDetails", attributes: ["id", "name"], required: false }],
    transaction,
  });

// GET /api/access/modules
// Screens for the admin checklist (only the assignable ones, in sidebar order)
exports.getModules = async (req, res) => {
  try {
    const modules = await Module.findAll(ASSIGNABLE_MODULES_QUERY);

    return res.status(200).json({
      success: true,
      message: "Modules fetched successfully.",
      data: modules,
    });
  } catch (error) {
    console.error("Get Modules Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get modules.",
    });
  }
};

// GET /api/access/user/:userId
// The checklist for one employee: every assignable screen with assigned true/false
exports.getUserAccess = async (req, res) => {
  const userId = parsePositiveInteger(req.params.userId, null);
  if (userId === null) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  try {
    const employee = await findEmployee(userId);

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found.",
      });
    }

    const isAdmin = isAdminUser(employee);

    const [modules, accessRows] = await Promise.all([
      Module.findAll({ ...ASSIGNABLE_MODULES_QUERY, raw: true }),
      UserModuleAccess.findAll({ where: { userId }, attributes: ["moduleId"], raw: true }),
    ]);
    const assignedIds = new Set(accessRows.map((row) => row.moduleId));

    return res.status(200).json({
      success: true,
      message: "Employee screen access fetched successfully.",
      data: {
        user: {
          id: employee.id,
          name: employee.name,
          role: employee.roleDetails?.name || employee.role || null,
        },
        // admin has every screen and can't be changed here
        isAdmin,
        modules: modules.map((module) => ({
          ...module,
          assigned: isAdmin || assignedIds.has(module.id),
        })),
        moduleKeys: modules
          .filter((module) => isAdmin || assignedIds.has(module.id))
          .map((module) => module.key),
      },
    });
  } catch (error) {
    console.error("Get User Access Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get employee screen access.",
    });
  }
};

// PUT /api/access/user/:userId   body: { moduleKeys: ["prospects", "clients"] }
// Replaces the employee's screens with exactly the ticked ones ([] removes all).
exports.updateUserAccess = async (req, res) => {
  const userId = parsePositiveInteger(req.params.userId, null);
  if (userId === null) {
    return res.status(400).json({
      success: false,
      message: "User ID must be a positive integer.",
    });
  }

  const { moduleKeys } = req.body || {};
  if (
    !Array.isArray(moduleKeys) ||
    moduleKeys.some((key) => typeof key !== "string" || !key.trim())
  ) {
    return res.status(400).json({
      success: false,
      message: "moduleKeys must be an array of screen keys.",
    });
  }

  const requestedKeys = [...new Set(moduleKeys.map((key) => key.trim()))];

  const transaction = await sequelize.transaction();
  try {
    const employee = await findEmployee(userId, transaction);

    if (!employee) {
      await transaction.rollback();
      return res.status(404).json({
        success: false,
        message: "Employee not found.",
      });
    }

    if (isAdminUser(employee)) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: "Admin has access to every screen. Screen access can't be changed for admin.",
      });
    }

    const modules = requestedKeys.length
      ? await Module.findAll({
          where: { key: { [Op.in]: requestedKeys }, active: true, isAssignable: true },
          attributes: ["id", "key", "name"],
          transaction,
        })
      : [];

    const foundKeys = new Set(modules.map((module) => module.key));
    const invalidKeys = requestedKeys.filter((key) => !foundKeys.has(key));
    if (invalidKeys.length) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Invalid screen key(s): ${invalidKeys.join(", ")}.`,
      });
    }

    await UserModuleAccess.destroy({ where: { userId }, transaction });

    if (modules.length) {
      await UserModuleAccess.bulkCreate(
        modules.map((module) => ({
          userId,
          moduleId: module.id,
          assignedBy: req.user.id,
        })),
        { transaction }
      );
    }

    await transaction.commit();

    return res.status(200).json({
      success: true,
      message: `Screen access updated for ${employee.name}.`,
      data: {
        userId,
        moduleKeys: modules.map((module) => module.key),
      },
    });
  } catch (error) {
    await transaction.rollback();
    console.error("Update User Access Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update employee screen access.",
    });
  }
};

// GET /api/access/me
// Screens of the logged-in user, for the sidebar and route guard
exports.getMyAccess = async (req, res) => {
  try {
    const access = await buildAccessPayload(req.user);

    return res.status(200).json({
      success: true,
      message: "Screen access fetched successfully.",
      data: access,
    });
  } catch (error) {
    console.error("Get My Access Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to get screen access.",
    });
  }
};
