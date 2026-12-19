const { param, query, body } = require("express-validator");
const { Company, Project } = require("../models");

const idParam = (name, label) =>
  param(name).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();

const optionalIdQuery = (name, label) =>
  query(name).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();

const companyIdQuery = query("companyId")
  .notEmpty().withMessage("Company ID is required").bail()
  .isInt({ min: 1 }).withMessage("Invalid company ID").bail()
  .toInt()
  .custom(async (companyId) => {
    const company = await Company.findByPk(companyId, { attributes: ["id"] });
    if (!company) throw new Error("Company not found");
    return true;
  });

/* ---------------- clients ---------------- */

exports.prospectIdParamRule = [idParam("prospectId", "prospect")];
exports.clientIdRule = [idParam("id", "client")];
exports.clientQuotationIdRule = [idParam("id", "client"), idParam("quotationId", "quotation")];

exports.clientListRules = [
  companyIdQuery,
  query("status")
    .optional({ values: "falsy" })
    .isIn(["all", "ACTIVE", "INACTIVE"]).withMessage("Status must be all, ACTIVE or INACTIVE."),
  optionalIdQuery("sourceProspectId", "prospect"),
  // PROSPECT = converted from a prospect, DIRECT = added from a direct quotation
  query("source")
    .optional({ values: "falsy" })
    .isIn(["all", "PROSPECT", "DIRECT"]).withMessage("Source must be all, PROSPECT or DIRECT."),
];

// the towers to convert; left out = every tower with an accepted quotation
exports.convertProspectRules = [
  body("towerIds").optional().isArray({ min: 1 }).withMessage("Select at least one tower to convert."),
  body("towerIds.*").isInt({ min: 1 }).withMessage("Invalid tower id").toInt(),
];

/* ---------------- projects ---------------- */

exports.projectIdRule = [idParam("id", "project")];
exports.projectEstimationIdRule = [idParam("id", "project"), idParam("estimationId", "estimation")];

exports.projectListRules = [
  companyIdQuery,
  optionalIdQuery("clientId", "client"),
  optionalIdQuery("sourceProspectId", "prospect"),
  query("status")
    .optional({ values: "falsy" })
    .isIn(["all", ...Project.STATUSES]).withMessage(`Status must be all or one of ${Project.STATUSES.join(", ")}.`),
];

exports.projectDocumentIdRule = [idParam("docId", "document")];

exports.projectDocumentListRules = [
  ...exports.projectIdRule,
  optionalIdQuery("towerId", "tower"),
];

exports.uploadProjectDrawingsRules = [
  ...exports.projectIdRule,
  body("towerId")
    .optional({ values: "falsy" })
    .isInt({ min: 1 }).withMessage("Invalid tower id")
    .toInt(),
];