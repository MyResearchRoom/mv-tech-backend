const jwt = require("jsonwebtoken");
const { User } = require("../models");

// "DESIGN HEAD", "design head" and "DESIGN_HEAD" are treated as the same role
const normalizeRoleName = (value) =>
  typeof value === "string" ? value.trim().replace(/[\s_]+/g, "_").toUpperCase() : "";
const { access_jwt_secret } = require("../config/config");

const authenticate = (requiredRoles = []) => {
  return async (req, res, next) => {
    try {
      const token =
        req.cookies?.accessToken ||
        req.header("Authorization")?.replace(/^Bearer\s+/i, "");

      if (!token) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized. Access token is missing.",
        });
      }

      const decoded = jwt.verify(token, access_jwt_secret);

      const user = await User.findByPk(decoded.id, {
        include: [{ association: "roleDetails", attributes: ["id", "name"], required: false }],
      });

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized. User not found.",
        });
      }

      if (!user.active) {
        return res.status(403).json({
          success: false,
          message:
            "Access is restricted. Please contact your administrator.",
        });
      }

      // Role name from the roles table, or the old role column for older users
      const userRole = normalizeRoleName(user.roleDetails?.name || user.role);

      // Access rule (option a):
      // - routes allowed only for ADMIN stay admin-only (employee and role management)
      // - every other route is open to any active logged-in user, whatever their role,
      //   so roles added from the frontend (e.g. SITE_ENGINEER) work without code changes
      const isAdminOnlyRoute =
        requiredRoles.length > 0 &&
        requiredRoles.every((role) => normalizeRoleName(role) === "ADMIN");

      if (isAdminOnlyRoute && userRole !== "ADMIN") {
        return res.status(403).json({
          success: false,
          message: "Forbidden. You do not have access to this resource.",
        });
      }

      req.user = user;

      next();
    } catch (error) {
      if (error.name === "TokenExpiredError") {
        return res.status(401).json({
          success: false,
          message: "Unauthorized. Access token has expired.",
        });
      }

      if (error.name === "JsonWebTokenError") {
        return res.status(401).json({
          success: false,
          message: "Unauthorized. Invalid access token.",
        });
      }

      console.error("Authentication Error:", error);

      return res.status(500).json({
        success: false,
        message: "Internal Server Error. Authentication failed.",
      });
    }
  };
};

module.exports = authenticate;

