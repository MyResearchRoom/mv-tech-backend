const { Module } = require("../models");
const { isAdminUser, getAllowedModules } = require("../utils/accessControl");

const checkAccess = (moduleKeys) => {
  const requiredKeys = (Array.isArray(moduleKeys) ? moduleKeys : [moduleKeys])
    .map((key) => String(key || "").trim())
    .filter(Boolean);

  if (!requiredKeys.length) {
    throw new Error("checkAccess() needs at least one module key.");
  }

  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized. Please login again.",
        });
      }

      if (isAdminUser(req.user)) return next();

      // loaded once per request, even if checkAccess runs more than once
      if (!req.moduleKeys) {
        const modules = await getAllowedModules(req.user);
        req.moduleKeys = new Set(modules.map((module) => module.key));
      }

      if (requiredKeys.some((key) => req.moduleKeys.has(key))) return next();

      const modules = await Module.findAll({
        where: { key: requiredKeys },
        attributes: ["name"],
        order: [["sortOrder", "ASC"]],
        raw: true,
      });
      const screenNames = modules.length
        ? modules.map((module) => module.name).join(" / ")
        : requiredKeys.join(" / ");

      return res.status(403).json({
        success: false,
        code: "NO_SCREEN_ACCESS",
        message: `You do not have access to ${screenNames} screen.`,
      });
    } catch (error) {
      console.error("Check Access Error:", error);
      return res.status(500).json({
        success: false,
        message: "Internal Server Error. Access check failed.",
      });
    }
  };
};

module.exports = checkAccess;
