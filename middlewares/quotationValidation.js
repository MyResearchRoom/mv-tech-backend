const { body, param, query } = require("express-validator");

const STATUSES = ["DRAFT", "SENT", "ACCEPTED", "REJECTED", "SUPERSEDED", "EXPIRED", "CANCELLED"];
const PERIOD_UNITS = ["DAYS", "WEEKS", "MONTHS", "YEARS"];

const idBody = (field, label) =>
  body(field).isInt({ min: 1 }).withMessage(`${label} is required.`).toInt();

const dateBody = (field, label, { optional = false } = {}) => {
  const chain = body(field);
  return (optional ? chain.optional({ values: "falsy" }) : chain.notEmpty().withMessage(`${label} is required.`).bail())
    .isDate({ format: "YYYY-MM-DD", strictMode: true })
    .withMessage(`${label} must be a valid date (YYYY-MM-DD).`);
};

const optionalCount = (field, label, max = 1200) =>
  body(field)
    .optional({ values: "null" })
    .custom((value) => value === "" || (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= max))
    .withMessage(`${label} must be a whole number between 0 and ${max}.`);

// Form fields shared by create and edit
const quotationFormRules = [
  body("title")
    .trim()
    .notEmpty().withMessage("Quotation title is required.")
    .isLength({ max: 255 }).withMessage("Quotation title must be 255 characters or fewer."),
  dateBody("quotationDate", "Quotation date"),
  dateBody("validUntil", "Valid until"),

  body("paymentTerms")
    .isArray({ min: 1, max: 20 }).withMessage("Add between 1 and 20 payment milestones."),
  body("paymentTerms.*.milestoneName")
    .trim()
    .notEmpty().withMessage("Milestone name is required.")
    .isLength({ max: 255 }).withMessage("Milestone name must be 255 characters or fewer."),
  body("paymentTerms.*.percent")
    .isFloat({ gt: 0, max: 100 }).withMessage("Milestone percentage must be more than 0 and at most 100.")
    .toFloat(),

  body("delivery").optional({ values: "null" }).isObject().withMessage("delivery must be an object."),
  optionalCount("delivery.deliveryPeriodValue", "Delivery period"),
  body("delivery.deliveryPeriodUnit")
    .optional({ values: "falsy" })
    .isIn(PERIOD_UNITS).withMessage(`Delivery period unit must be one of ${PERIOD_UNITS.join(", ")}.`),
  body("delivery.deliveryLocation")
    .optional({ values: "null" })
    .isString().trim()
    .isLength({ max: 500 }).withMessage("Delivery location must be 500 characters or fewer."),
  optionalCount("delivery.mobilisationDays", "Mobilisation period", 3650),
  optionalCount("delivery.executionPeriodValue", "Execution period"),
  body("delivery.executionPeriodUnit")
    .optional({ values: "falsy" })
    .isIn(PERIOD_UNITS).withMessage(`Execution period unit must be one of ${PERIOD_UNITS.join(", ")}.`),
  optionalCount("delivery.warrantyMonths", "Warranty period", 600),
  // master_dropdown_values id (typeCode WARRANTY_STARTS_FROM), checked in the controller
  body("delivery.warrantyStartsFromId")
    .optional({ values: "falsy" })
    .isInt({ min: 1 }).withMessage("Invalid warranty starts from option.")
    .toInt(),
  optionalCount("delivery.defectLiabilityMonths", "Defect liability period", 600),

  body("scopeInclusionIds").optional({ values: "null" }).isArray({ max: 200 }).withMessage("scopeInclusionIds must be an array."),
  body("scopeInclusionIds.*").isInt({ min: 1 }).withMessage("Invalid scope inclusion.").toInt(),
  body("scopeExclusionIds").optional({ values: "null" }).isArray({ max: 200 }).withMessage("scopeExclusionIds must be an array."),
  body("scopeExclusionIds.*").isInt({ min: 1 }).withMessage("Invalid scope exclusion.").toInt(),

  body("termsAndConditions").optional({ values: "null" }).isArray({ max: 100 }).withMessage("Add at most 100 terms."),
  body("termsAndConditions.*")
    .isString().withMessage("Each term must be text.")
    .trim()
    .isLength({ max: 2000 }).withMessage("Each term must be 2000 characters or fewer."),

  body("remarks")
    .optional({ values: "null" })
    .isString().trim()
    .isLength({ max: 5000 }).withMessage("Remarks must be 5000 characters or fewer."),

  // changed BOQ lines; lines not listed keep their quantity and prices
  body("items").optional({ values: "null" }).isArray({ max: 5000 }).withMessage("items must be an array."),
  body("items.*.estimationItemId").isInt({ min: 1 }).withMessage("Each item needs its estimationItemId.").toInt(),
  body("items.*.quantity")
    .optional({ values: "null" })
    .isFloat({ min: 0, max: 9999999999 }).withMessage("Quantity must be 0 or more.")
    .toFloat(),
  body("items.*.unitPrice")
    .optional({ values: "null" })
    .isFloat({ min: 0, max: 999999999999 }).withMessage("Rate must be 0 or more.")
    .toFloat(),
  body("items.*.labourInstallationCharge")
    .optional({ values: "null" })
    .isFloat({ min: 0, max: 999999999999 }).withMessage("Labour & installation charge must be 0 or more.")
    .toFloat(),

  // floors of the tower to quote (prospect_tower_floors ids); left out = every floor (create) /
  // the current floors (edit). Checked against the tower in the controller.
  body("floorIds")
    .optional({ values: "null" })
    .isArray({ min: 1, max: 1000 }).withMessage("Select at least one floor."),
  body("floorIds.*").isInt({ min: 1 }).withMessage("Invalid floor.").toInt(),
];

const createQuotationRules = [
  idBody("prospectId", "Prospect"),
  idBody("towerId", "Tower"),
  idBody("estimationId", "Reference BOQ"),
  ...quotationFormRules,
];

const updateQuotationRules = [
  param("id").isInt({ min: 1 }).withMessage("Quotation ID must be a positive integer.").toInt(),
  body("estimationId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid reference BOQ.").toInt(),
  ...quotationFormRules,
];

const quotationIdRule = [
  param("id").isInt({ min: 1 }).withMessage("Quotation ID must be a positive integer.").toInt(),
];

const quotationNoRule = [
  param("quotationNo")
    .trim()
    .matches(/^[A-Z]+-\d{4}-\d+$/).withMessage("Invalid quotation number."),
];

const statusRemarksRules = [
  ...quotationIdRule,
  body("remarks")
    .optional({ values: "null" })
    .isString().trim()
    .isLength({ max: 5000 }).withMessage("Remarks must be 5000 characters or fewer."),
];

const rejectQuotationRules = [
  ...quotationIdRule,
  body("reason")
    .trim()
    .notEmpty().withMessage("Rejection reason is required.")
    .isLength({ max: 500 }).withMessage("Rejection reason must be 500 characters or fewer."),
];

const reviseQuotationRules = [
  ...quotationIdRule,
  body("estimationId").optional({ values: "null" }).isInt({ min: 1 }).withMessage("Invalid reference BOQ.").toInt(),
  dateBody("quotationDate", "Quotation date", { optional: true }),
  dateBody("validUntil", "Valid until", { optional: true }),
];

const optionalIdQuery = (field) =>
  query(field).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`${field} must be a positive integer.`).toInt();

const listQuotationRules = [
  optionalIdQuery("prospectId"),
  optionalIdQuery("prospectProjectId"),
  optionalIdQuery("towerId"),
  optionalIdQuery("estimationId"),
  optionalIdQuery("companyId"),
  // one status or a comma list: status=DRAFT,SENT
  query("status")
    .optional({ values: "falsy" })
    .custom((value) => String(value).split(",").every((status) => STATUSES.includes(status.trim().toUpperCase())))
    .withMessage(`status must be one or more of ${STATUSES.join(", ")}.`),
  query("latestOnly").optional({ values: "falsy" }).isIn(["true", "false"]).withMessage("latestOnly must be true or false."),
];

const approvedEstimationsRules = [
  query("prospectId").isInt({ min: 1 }).withMessage("prospectId is required.").toInt(),
  optionalIdQuery("towerId"),
];

// GET /estimationFloors/:estimationId?exceptQuotationId=
const estimationFloorsRules = [
  param("estimationId").isInt({ min: 1 }).withMessage("Reference BOQ ID must be a positive integer.").toInt(),
  optionalIdQuery("exceptQuotationId"),
];

module.exports = {
  estimationFloorsRules,
  createQuotationRules,
  updateQuotationRules,
  quotationIdRule,
  quotationNoRule,
  statusRemarksRules,
  rejectQuotationRules,
  reviseQuotationRules,
  listQuotationRules,
  approvedEstimationsRules,
  estimationFloorsRules,
};
