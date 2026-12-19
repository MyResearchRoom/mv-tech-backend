const { Company } = require("../models");
const { httpError } = require("./httpError");

const extractRawCompanyId = (req) =>
  req.query?.companyId ?? req.body?.companyId ?? req.headers?.["x-company-id"];

/**
 * Resolves and verifies active company scoping for all inventory/procurement requests.
 * Rejects missing, invalid, or unknown companyId so records cannot cross company boundaries.
 */
const resolveCompanyId = async (req, { transaction } = {}) => {
  const raw = extractRawCompanyId(req);
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    throw httpError(400, "companyId is required.");
  }

  const companyId = Number(raw);
  if (!Number.isSafeInteger(companyId) || companyId < 1) {
    throw httpError(400, "companyId must be a positive integer.");
  }

  const company = await Company.findByPk(companyId, {
    attributes: ["id", "companyName", "state", "status"],
    transaction,
  });

  if (!company) {
    throw httpError(404, "Company not found.");
  }

  return company;
};

/**
 * Express middleware that attaches req.companyId and req.company.
 */
const requireCompanyScope = async (req, res, next) => {
  try {
    const company = await resolveCompanyId(req);
    req.companyId = company.id;
    req.company = company;
    return next();
  } catch (error) {
    const status = error.statusCode || error.status || 500;
    return res.status(status).json({
      success: false,
      message: error.message || "Invalid company scope.",
    });
  }
};

module.exports = {
  extractRawCompanyId,
  resolveCompanyId,
  requireCompanyScope,
};
