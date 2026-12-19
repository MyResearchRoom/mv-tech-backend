const { Op } = require("sequelize");
const { Module, UserModuleAccess } = require("../models");
const { ADMIN } = require("./constants");

// "DESIGN HEAD", "design head" and "DESIGN_HEAD" are treated as the same role
const normalizeRoleName = (value) =>
  typeof value === "string" ? value.trim().replace(/[\s_]+/g, "_").toUpperCase() : "";

const ADMIN_ROLE = normalizeRoleName(ADMIN);

// user must be loaded with the roleDetails association (authenticate does this)
const isAdminUser = (user) =>
  normalizeRoleName(user?.roleDetails?.name || user?.role) === ADMIN_ROLE;

const MODULE_ATTRIBUTES = ["id", "key", "name", "path", "sortOrder", "isAssignable"];

// Screens the user can open, in sidebar order:
//   ADMIN    -> every active screen
//   employee -> active screens assigned to them + screens everyone gets (isAssignable = false)
const getAllowedModules = async (user) => {
  if (isAdminUser(user)) {
    return Module.findAll({
      where: { active: true },
      attributes: MODULE_ATTRIBUTES,
      order: [["sortOrder", "ASC"], ["id", "ASC"]],
      raw: true,
    });
  }

  const assignedRows = await UserModuleAccess.findAll({
    where: { userId: user.id },
    attributes: ["moduleId"],
    raw: true,
  });
  const assignedIds = assignedRows.map((row) => row.moduleId);

  return Module.findAll({
    where: {
      active: true,
      [Op.or]: [
        { isAssignable: false },
        ...(assignedIds.length ? [{ id: { [Op.in]: assignedIds } }] : []),
      ],
    },
    attributes: MODULE_ATTRIBUTES,
    order: [["sortOrder", "ASC"], ["id", "ASC"]],
    raw: true,
  });
};

// Payload sent to the frontend at login and from GET /api/access/me
const buildAccessPayload = async (user) => {
  const modules = await getAllowedModules(user);
  return {
    isAdmin: isAdminUser(user),
    modules: modules.map(({ key, name, path }) => ({ key, name, path })),
    moduleKeys: modules.map((module) => module.key),
  };
};

module.exports = {
  normalizeRoleName,
  isAdminUser,
  getAllowedModules,
  buildAccessPayload,
};
