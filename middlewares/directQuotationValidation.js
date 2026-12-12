const { body, param, query } = require("express-validator");
const { Company } = require("../models");

const STATUSES = ["DRAFT", "SENT", "ACCEPTED", "REJECTED", "SUPERSEDED", "EXPIRED", "CANCELLED"];
const PERIOD_UNITS = ["DAYS", "WEEKS", "MONTHS", "YEARS"];
const LINE_TYPES = ["ITEM", "OTHER_CHARGE"];
// GST % on an OTHER_CHARGE line: any rate 0–100, at most 2 decimals (e.g. 0, 5, 12.5, 18)
const GST_RATE_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;
const isValidGstRate = (value) => {
  const text = String(value ?? "").trim();
  return GST_RATE_PATTERN.test(text) && Number(text) <= 100;
};
const CLIENT_SOURCES = ["PROSPECT", "DIRECT"];
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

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

const optionalText = (field, label, max) =>
  body(field)
    .optional({ values: "null" })
    .isString().withMessage(`${label} must be text.`)
    .trim()
    .isLength({ max }).withMessage(`${label} must be ${max} characters or fewer.`);

const companyExists = async (companyId) => {
  const company = await Company.findByPk(companyId, { attributes: ["id"] });
  if (!company) throw new Error("Company not found.");
  return true;
};

const isOtherCharge = (req, index) => req.body?.items?.[index]?.lineType === "OTHER_CHARGE";
const lineIndex = (path) => Number(String(path).match(/items\[(\d+)\]/)?.[1]);

/* ---------------- client ---------------- */

// existing client: clientId; new client: newClient { ... } (saved in clients with source DIRECT)
const clientRules = [
  body("clientId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("Invalid client.").toInt(),

  body("newClient").optional({ values: "null" }).isObject().withMessage("newClient must be an object."),
  body("newClient.name")
    .if(body("newClient").exists({ values: "null" }))
    .trim()
    .notEmpty().withMessage("Client name is required.")
    .isLength({ max: 200 }).withMessage("Client name must be 200 characters or fewer."),
  optionalText("newClient.legalName", "Legal name", 200),
  optionalText("newClient.contactPerson", "Contact person", 100),
  body(["newClient.mobile", "newClient.phone"])
    .optional({ values: "falsy" })
    .trim()
    .matches(/^[0-9+\-\s]{7,20}$/).withMessage("Enter a valid phone number."),
  body("newClient.email")
    .optional({ values: "falsy" })
    .trim()
    .isEmail().withMessage("Enter a valid email.")
    .isLength({ max: 150 }).withMessage("Email must be 150 characters or fewer."),
  body("newClient.unregistered").optional({ values: "null" }).isBoolean().withMessage("unregistered must be true or false."),
  // GSTIN is required unless the client is marked unregistered
  body("newClient.gstin")
    .if(body("newClient").exists({ values: "null" }))
    .customSanitizer((value) => (value === undefined || value === null ? value : String(value).trim().toUpperCase()))
    .custom((value, { req }) => {
      const unregistered = [true, "true"].includes(req.body.newClient?.unregistered);
      if (unregistered) return true;
      if (!value) throw new Error("GSTIN is required (or mark the client as unregistered).");
      if (!GSTIN_PATTERN.test(value)) throw new Error("Enter a valid 15-character GSTIN.");
      return true;
    }),
  body("newClient.stateCode")
    .optional({ values: "falsy" })
    .trim()
    .matches(/^[0-9]{2}$/).withMessage("State code must be 2 digits (e.g. 27)."),
  optionalText("newClient.billingAddress", "Billing address", 2000),
  optionalText("newClient.gstStatus", "GST status", 50),
  optionalText("newClient.taxpayerType", "Taxpayer type", 50),
];

/* ---------------- form ---------------- */

const quotationFormRules = [
  body("title")
    .trim()
    .notEmpty().withMessage("Quotation title is required.")
    .isLength({ max: 255 }).withMessage("Quotation title must be 255 characters or fewer."),
  dateBody("quotationDate", "Quotation date"),
  dateBody("validUntil", "Valid until"),
  optionalText("siteAddress", "Site address", 2000),

  // lines: ITEM { masterListId, quantity, unitPrice } / OTHER_CHARGE { name, quantity, unitPrice, gstRate }
  body("items").isArray({ min: 1, max: 1000 }).withMessage("Add at least one item."),
  body("items.*.lineType")
    .optional({ values: "falsy" })
    .isIn(LINE_TYPES).withMessage(`Line type must be ${LINE_TYPES.join(" or ")}.`),
  body("items.*.masterListId")
    .custom((value, { req, path }) => isOtherCharge(req, lineIndex(path)) || Number.isInteger(Number(value)) && Number(value) > 0)
    .withMessage("Select an item from the Item Master."),
  body("items.*.name")
    .custom((value, { req, path }) => {
      if (!isOtherCharge(req, lineIndex(path))) return true;
      const name = String(value || "").trim();
      return name.length > 0 && name.length <= 255;
    })
    .withMessage("Charge name is required (255 characters or fewer)."),
  body("items.*.quantity")
    .isFloat({ gt: 0, max: 9999999999 }).withMessage("Quantity must be more than 0.")
    .toFloat(),
  body("items.*.unitPrice")
    .isFloat({ min: 0, max: 999999999999 }).withMessage("Rate must be 0 or more.")
    .toFloat(),
  body("items.*.gstRate")
    .custom((value, { req, path }) =>
      !isOtherCharge(req, lineIndex(path)) || isValidGstRate(value)
    )
    .withMessage("GST on a charge must be between 0 and 100 with at most 2 decimal places."),
  body("items.*.hsnCode").optional({ values: "null" }).isString().trim().isLength({ max: 20 }).withMessage("HSN / SAC must be 20 characters or fewer."),
  body("items.*.unit").optional({ values: "null" }).isString().trim().isLength({ max: 50 }).withMessage("Unit must be 50 characters or fewer."),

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
  optionalText("delivery.deliveryLocation", "Delivery location", 500),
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

  // termsAndConditions: ["...", "..."]  or  termsText: one term per line
  body("termsAndConditions").optional({ values: "null" }).isArray({ max: 100 }).withMessage("Add at most 100 terms."),
  body("termsAndConditions.*")
    .isString().withMessage("Each term must be text.")
    .trim()
    .isLength({ max: 2000 }).withMessage("Each term must be 2000 characters or fewer."),
  optionalText("termsText", "Terms & conditions", 50000),

  optionalText("remarks", "Remarks", 5000),
  body("send").optional({ values: "null" }).isBoolean().withMessage("send must be true or false."),
];

const quotationIdRule = [
  param("id").isInt({ min: 1 }).withMessage("Quotation ID must be a positive integer.").toInt(),
];

const createDirectQuotationRules = [
  body("companyId")
    .notEmpty().withMessage("Company is required.").bail()
    .isInt({ min: 1 }).withMessage("Invalid company.").bail()
    .toInt()
    .custom(companyExists),
  ...clientRules,
  ...quotationFormRules,
];

const updateDirectQuotationRules = [...quotationIdRule, ...clientRules, ...quotationFormRules];

const quotationNoRule = [
  param("quotationNo")
    .trim()
    .matches(/^[A-Z]+-\d{4}-\d+$/).withMessage("Invalid quotation number."),
];

const statusRemarksRules = [...quotationIdRule, optionalText("remarks", "Remarks", 5000)];

const rejectQuotationRules = [
  ...quotationIdRule,
  body("reason")
    .trim()
    .notEmpty().withMessage("Rejection reason is required.")
    .isLength({ max: 500 }).withMessage("Rejection reason must be 500 characters or fewer."),
];

const reviseQuotationRules = [
  ...quotationIdRule,
  dateBody("quotationDate", "Quotation date", { optional: true }),
  dateBody("validUntil", "Valid until", { optional: true }),
];

const optionalIdQuery = (field) =>
  query(field).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`${field} must be a positive integer.`).toInt();

// quotation date range (YYYY-MM-DD), e.g. last 30 days / this month
const dateRangeRules = [
  query(["fromDate", "toDate"])
    .optional({ values: "falsy" })
    .isDate({ format: "YYYY-MM-DD", strictMode: true }).withMessage("Dates must be YYYY-MM-DD."),
  query("toDate")
    .optional({ values: "falsy" })
    .custom((toDate, { req }) => !req.query.fromDate || toDate >= req.query.fromDate)
    .withMessage("toDate must be on or after fromDate."),
];

// Quotations are always listed for one company (the active company in the app):
// without companyId the list would mix every company's quotations.
const requiredCompanyQuery = query("companyId")
  .notEmpty().withMessage("Company ID is required.").bail()
  .isInt({ min: 1 }).withMessage("Invalid company ID.").bail()
  .toInt();

const listQuotationRules = [
  requiredCompanyQuery,
  optionalIdQuery("clientId"),
  // one status or a comma list: status=DRAFT,SENT
  query("status")
    .optional({ values: "falsy" })
    .custom((value) => String(value).split(",").every((status) => STATUSES.includes(status.trim().toUpperCase())))
    .withMessage(`status must be one or more of ${STATUSES.join(", ")}.`),
  query("latestOnly").optional({ values: "falsy" }).isIn(["true", "false"]).withMessage("latestOnly must be true or false."),
  ...dateRangeRules,
];

const summaryRules = [
  requiredCompanyQuery,
  optionalIdQuery("clientId"),
  ...dateRangeRules,
  query("expiringInDays")
    .optional({ values: "falsy" })
    .isInt({ min: 1, max: 365 }).withMessage("expiringInDays must be between 1 and 365.")
    .toInt(),
];

const clientOptionsRules = [
  query("companyId")
    .notEmpty().withMessage("Company ID is required.").bail()
    .isInt({ min: 1 }).withMessage("Invalid company ID.").bail()
    .toInt()
    .custom(companyExists),
  query("source")
    .optional({ values: "falsy" })
    .isIn(CLIENT_SOURCES).withMessage(`source must be ${CLIENT_SOURCES.join(" or ")}.`),
];

module.exports = {
  createDirectQuotationRules,
  updateDirectQuotationRules,
  quotationIdRule,
  quotationNoRule,
  statusRemarksRules,
  rejectQuotationRules,
  reviseQuotationRules,
  listQuotationRules,
  summaryRules,
  clientOptionsRules,
};
