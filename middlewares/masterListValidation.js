const { body, param, query } = require("express-validator");

const POSITIVE_INT = /^[1-9]\d*$/;

const REQUIRED_TEXT_FIELDS = [
  ["productName", 255, "Product name"],
  ["brand", 150, "Brand"],
];

const OPTIONAL_TEXT_FIELDS = [
  ["hsnCode", 20, "HSN code"],
  ["productCategory", 150, "Product category"],
  ["unit", 50, "Unit"],
  ["itemGroup", 100, "Item group"],
  ["itemType", 100, "Item type"],
  ["modelNumber", 100, "Model number"],
];

// Labour & installation: amount per unit and GST % on it. Empty / null -> 0 (default).
const LABOUR_CHARGE_FIELD = "labourAndInstallationCharges";
const LABOUR_GST_FIELD = "gstForLabourAndInstallationCharges";
const MAX_AMOUNT = 999999999999.99; // DECIMAL(14, 2)

const UPDATABLE_FIELDS = [
  ...REQUIRED_TEXT_FIELDS.map(([field]) => field),
  ...OPTIONAL_TEXT_FIELDS.map(([field]) => field),
  "gstRate",
  LABOUR_CHARGE_FIELD,
  LABOUR_GST_FIELD,
];

// removePhotoIds can come as an array, a JSON string "[1,2]" or "1,2" (multipart form)
const toIdList = (value) => {
  if (value === undefined || value === null || value === "") return [];
  let list = value;
  if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("[")) {
      try { list = JSON.parse(text); } catch { return null; }
    } else {
      list = text.split(",");
    }
  }
  if (!Array.isArray(list)) list = [list];
  const ids = list.map((id) => String(id).trim());
  if (ids.some((id) => !POSITIVE_INT.test(id))) return null;
  return [...new Set(ids.map(Number))];
};

// Empty string / null clears the value; otherwise 0–100 with up to 2 decimals.
const gstRateRule = () =>
  body("gstRate")
    .optional()
    .customSanitizer((value) => (value === "" || value === null ? null : value))
    .custom((value) => {
      if (value === null) return true;
      const text = String(value).trim();
      if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text) || Number(text) > 100) {
        throw new Error("GST rate must be a number between 0 and 100 with at most 2 decimal places.");
      }
      return true;
    })
    .customSanitizer((value) => (value === null ? null : Number(value)));

// Labour & installation charge per unit: 0 or more, up to 2 decimals. Empty / null -> 0.
const labourChargeRule = () =>
  body(LABOUR_CHARGE_FIELD)
    .optional()
    .customSanitizer((value) => (value === "" || value === null ? 0 : value))
    .custom((value) => {
      const text = String(value).trim();
      if (!/^\d+(?:\.\d{1,2})?$/.test(text) || Number(text) > MAX_AMOUNT) {
        throw new Error("Labour & installation charges must be 0 or more with at most 2 decimal places.");
      }
      return true;
    })
    .customSanitizer((value) => Number(value));

// GST % on labour & installation: 0–100, up to 2 decimals. Empty / null -> 0.
const labourGstRule = () =>
  body(LABOUR_GST_FIELD)
    .optional()
    .customSanitizer((value) => (value === "" || value === null ? 0 : value))
    .custom((value) => {
      const text = String(value).trim();
      if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text) || Number(text) > 100) {
        throw new Error("GST for labour & installation must be a number between 0 and 100 with at most 2 decimal places.");
      }
      return true;
    })
    .customSanitizer((value) => Number(value));

const optionalTextRules = () =>
  OPTIONAL_TEXT_FIELDS.map(([field, max, label]) =>
    body(field)
      .optional({ values: "null" })
      .trim()
      .isLength({ max })
      .withMessage(`${label} must be ${max} characters or fewer.`)
  );

const noItemCodeRule = () =>
  body("itemCode")
    .not()
    .exists()
    .withMessage("Item code is generated automatically and cannot be set.");

exports.masterListIdRule = [
  param("id")
    .isInt({ min: 1 })
    .withMessage("Master list ID must be a positive integer.")
    .toInt(),
];

exports.masterListPhotoIdRule = [
  param("photoId")
    .isInt({ min: 1 })
    .withMessage("Photo ID must be a positive integer.")
    .toInt(),
];

exports.createMasterListRules = [
  noItemCodeRule(),
  ...REQUIRED_TEXT_FIELDS.map(([field, max, label]) =>
    body(field)
      .trim()
      .notEmpty().withMessage(`${label} is required.`).bail()
      .isLength({ max }).withMessage(`${label} must be ${max} characters or fewer.`)
  ),
  ...optionalTextRules(),
  gstRateRule(),
  labourChargeRule(),
  labourGstRule(),
];

exports.updateMasterListRules = [
  ...exports.masterListIdRule,
  noItemCodeRule(),
  body().custom((value, { req }) => {
    const sent = (field) => Object.prototype.hasOwnProperty.call(value || {}, field);
    const hasFieldUpdate = UPDATABLE_FIELDS.some(sent);
    const hasPhotoUpdate = (req.files && req.files.length > 0) || sent("removePhotoIds");
    if (!hasFieldUpdate && !hasPhotoUpdate) {
      throw new Error("Provide at least one field, photo, or removePhotoIds to update.");
    }
    return true;
  }),
  // required fields may be changed but not cleared
  ...REQUIRED_TEXT_FIELDS.map(([field, max, label]) =>
    body(field)
      .optional()
      .trim()
      .notEmpty().withMessage(`${label} cannot be empty.`).bail()
      .isLength({ max }).withMessage(`${label} must be ${max} characters or fewer.`)
  ),
  ...optionalTextRules(),
  gstRateRule(),
  labourChargeRule(),
  labourGstRule(),
  body("removePhotoIds")
    .optional()
    .customSanitizer(toIdList)
    .custom((value) => Array.isArray(value))
    .withMessage("removePhotoIds must be a list of positive integer photo IDs."),
];

exports.masterListListRules = [
  query("searchTerm")
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 200 })
    .withMessage("Search term must be 200 characters or fewer."),
  ...["brand", "productCategory", "itemGroup", "itemType", "unit"].map((field) =>
    query(field)
      .optional({ values: "falsy" })
      .trim()
      .isLength({ max: 150 })
      .withMessage(`${field} must be 150 characters or fewer.`)
  ),
];

exports.MASTER_LIST_UPDATABLE_FIELDS = UPDATABLE_FIELDS;
exports.MASTER_LIST_NUMBER_FIELDS = ["gstRate", LABOUR_CHARGE_FIELD, LABOUR_GST_FIELD];
exports.MASTER_LIST_MAX_AMOUNT = MAX_AMOUNT;
exports.MASTER_LIST_REQUIRED_TEXT_FIELDS = REQUIRED_TEXT_FIELDS;
exports.MASTER_LIST_OPTIONAL_TEXT_FIELDS = OPTIONAL_TEXT_FIELDS;
