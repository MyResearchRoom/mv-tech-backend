const { body, param, query } = require("express-validator");

const optional = { checkFalsy: true };
// unit text is not validated: it is filled from unitId (master)
const updateableTextFields = [
  ["name", 255, "Item name"],
  ["modelNumber", 100, "Model number"],
  ["company", 150, "Company"],
  ["hsnCode", 20, "HSN code"],
  ["category", 150, "Category"],
  ["itemGroup", 100, "Item group"],
  ["itemType", 100, "Item type"],
  ["barcode", 100, "Barcode"],
  ["rackBox", 100, "Rack/box"],
];

// <field>Id columns that point to master_dropdown_values
const MASTER_ID_FIELDS = ["itemCompanyId", "categoryId", "itemGroupId", "itemTypeId", "unitId"];
// these IDs replace a required text column, so they can't be empty
const REQUIRED_MASTER_ID_FIELDS = ["unitId"];
const POSITIVE_INT = /^[1-9]\d*$/;

// Optional IDs: null or "" clears the value; otherwise a positive integer.
// Required IDs: must be sent on create; on update they can be changed but not cleared.
const masterIdRules = ({ isCreate }) =>
  MASTER_ID_FIELDS.map((field) => {
    if (REQUIRED_MASTER_ID_FIELDS.includes(field)) {
      const rule = isCreate ? body(field) : body(field).optional();
      return rule
        .exists({ values: "falsy" }).withMessage(`${field} is required.`).bail()
        .matches(POSITIVE_INT).withMessage(`${field} must be a positive integer.`)
        .toInt();
    }
    return body(field)
      .optional()
      .custom((value) => value === null || value === "" || POSITIVE_INT.test(String(value)))
      .withMessage(`${field} must be a positive integer.`);
  });

const stockQuantityRule = (required) => {
  const rule = body("quantity");
  if (!required) rule.optional();
  return rule
    .isFloat({ min: 0.01, max: 99999999.99 })
    .withMessage("Quantity must be greater than zero and at most 8 digits with 2 decimal places.")
    .bail()
    .custom((value) => /^\d{1,8}(?:\.\d{1,2})?$/.test(String(value)))
    .withMessage("Quantity must be greater than zero and at most 8 digits with 2 decimal places.")
    .toFloat();
};

const stockRateRule = () =>
  body("rate")
    .optional()
    .isFloat({ min: 0, max: 999999999999.99 })
    .withMessage("Rate must be a non-negative number with at most 2 decimal places.")
    .bail()
    .custom((value) => /^\d{1,12}(?:\.\d{1,2})?$/.test(String(value)))
    .withMessage("Rate must be a non-negative number with at most 2 decimal places.")
    .toFloat();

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

const modelNumberRule = () =>
  body("modelNumber")
    .optional({ values: "null" })
    .trim()
    .isLength({ max: 100 }).withMessage("Model number must be 100 characters or fewer.");

exports.createInventoryItemRules = [
  body("name")
    .trim()
    .notEmpty().withMessage("Item name is required.").bail()
    .isLength({ max: 255 }).withMessage("Item name must be 255 characters or fewer."),
  modelNumberRule(),
  body("company").optional(optional).trim().isLength({ max: 150 }).withMessage("Company must be 150 characters or fewer."),
  
  // unit text is filled from unitId (master)
  ...masterIdRules({ isCreate: true }),
  body("hsnCode").optional(optional).trim().isLength({ max: 20 }).withMessage("HSN code must be 20 characters or fewer."),
  body("category").optional(optional).trim().isLength({ max: 150 }).withMessage("Category must be 150 characters or fewer."),
  body("itemGroup").optional(optional).trim().isLength({ max: 100 }).withMessage("Item group must be 100 characters or fewer."),
  body("itemType").optional(optional).trim().isLength({ max: 100 }).withMessage("Item type must be 100 characters or fewer."),
  body("barcode").optional(optional).trim().isLength({ max: 100 }).withMessage("Barcode must be 100 characters or fewer."),
  body("rackBox").optional(optional).trim().isLength({ max: 100 }).withMessage("Rack/box must be 100 characters or fewer."),
  body("price")
    .optional()
    .isFloat({ min: 0, max: 999999999999.99 })
    .withMessage("Price must be a non-negative number with at most 2 decimal places.")
    .bail()
    .custom((value) => /^\d{1,12}(?:\.\d{1,2})?$/.test(String(value)))
    .withMessage("Price must be a non-negative number with at most 2 decimal places.")
    .toFloat(),
  body("reorderLevel")
    .optional()
    .isFloat({ min: 0, max: 99999999.99 })
    .withMessage("Reorder level must be a non-negative number with at most 2 decimal places.")
    .bail()
    .custom((value) => /^\d{1,8}(?:\.\d{1,2})?$/.test(String(value)))
    .withMessage("Reorder level must be a non-negative number with at most 2 decimal places."),

];

exports.inventoryListRules = [
  query("active")
    .optional()
    .isIn(["true", "false"])
    .withMessage("Active filter must be true or false."),
  query("company")
    .optional(optional)
    .trim()
    .isLength({ max: 150 })
    .withMessage("Company must be 150 characters or fewer."),
  query("stockStatus")
    .optional()
    .isIn(["lowStock", "inStock", "outOfStock"])
    .withMessage("Stock status must be lowStock, inStock, or outOfStock."),
  ...MASTER_ID_FIELDS.map((field) =>
    query(field)
      .optional(optional)
      .isInt({ min: 1 })
      .withMessage(`${field} must be a positive integer.`)
      .toInt()
  ),
];

exports.inventoryStockQueryRules = [
  query("searchTerm")
    .optional(optional)
    .trim()
    .isLength({ max: 200 })
    .withMessage("Search term must be 200 characters or fewer."),
  query("entryDate")
    .optional()
    .isISO8601({ strict: true, strictSeparator: true })
    .withMessage("Entry date must be a valid date in YYYY-MM-DD format."),
];

exports.inventoryItemIdRule = [
  param("id")
    .isInt({ min: 1 })
    .withMessage("Inventory item ID must be a positive integer.")
    .toInt(),
];

exports.changeInventoryItemStatusRules = [
  ...exports.inventoryItemIdRule,
];

exports.addInventoryStockRules = [
  body("itemId")
    .isInt({ min: 1 })
    .withMessage("Inventory item ID must be a positive integer.")
    .toInt(),
  body("entryDate")
    .isISO8601({ strict: true, strictSeparator: true })
    .withMessage("Entry date must be a valid date in YYYY-MM-DD format."),
  stockQuantityRule(true),
  stockRateRule(),
  body("supplierName")
    .optional(optional)
    .trim()
    .isLength({ max: 200 })
    .withMessage("Supplier name must be 200 characters or fewer."),
  body("remarks").optional(optional).trim(),
];

exports.updateInventoryStockRules = [
  param("id")
    .isInt({ min: 1 })
    .withMessage("Inventory stock entry ID must be a positive integer.")
    .toInt(),
  body().custom((value, { req }) => {
    const stockFields = ["entryDate", "quantity", "rate", "supplierName", "remarks"];
    if (
      !stockFields.some((field) => Object.prototype.hasOwnProperty.call(value || {}, field)) &&
      !req.file
    ) {
      throw new Error("Provide at least one stock entry field or document to update.");
    }
    return true;
  }),
  body("entryDate")
    .optional()
    .isISO8601({ strict: true, strictSeparator: true })
    .withMessage("Entry date must be a valid date in YYYY-MM-DD format."),
  stockQuantityRule(false),
  stockRateRule(),
  body("supplierName")
    .optional(optional)
    .trim()
    .isLength({ max: 200 })
    .withMessage("Supplier name must be 200 characters or fewer."),
  body("remarks").optional(optional).trim(),
];

exports.updateInventoryItemRules = [
  ...exports.inventoryItemIdRule,
  body().custom((value, { req }) => {
    const sent = (field) => Object.prototype.hasOwnProperty.call(value || {}, field);
    const hasFieldUpdate = [
      ...updateableTextFields.map(([field]) => field),
      "reorderLevel",
      "price",
      ...MASTER_ID_FIELDS,
    ].some(sent);
    const hasPhotoUpdate = (req.files && req.files.length > 0) || sent("removePhotoIds");
    if (!hasFieldUpdate && !hasPhotoUpdate) {
      throw new Error("Provide at least one inventory item field, photo, or removePhotoIds to update.");
    }
    return true;
  }),

  body("removePhotoIds")
    .optional()
    .customSanitizer(toIdList)
    .custom((value) => Array.isArray(value))
    .withMessage("removePhotoIds must be a list of positive integer photo IDs."),

  body("itemCode")
    .not()
    .exists()
    .withMessage("Item code is generated and cannot be changed."),

  ...masterIdRules({ isCreate: false }),

  ...updateableTextFields.map(([field, maxLength, label]) => {
    const rule = body(field)
      .optional(field === "name" ? undefined : optional)
      .trim();
    if (field === "name") {
      rule.notEmpty().withMessage(`${label} cannot be empty.`).bail();
    }
    return rule
      .isLength({ max: maxLength })
      .withMessage(`${label} must be ${maxLength} characters or fewer.`);
  }),
  body("reorderLevel")
    .optional()
    .isFloat({ min: 0, max: 99999999.99 })
    .withMessage("Reorder level must be a non-negative number with at most 2 decimal places.")
    .bail()
    .custom((value) => /^\d{1,8}(?:\.\d{1,2})?$/.test(String(value)))
    .withMessage("Reorder level must be a non-negative number with at most 2 decimal places."),
  body("price")
    .optional()
    .isFloat({ min: 0, max: 999999999999.99 })
    .withMessage("Price must be a non-negative number with at most 2 decimal places.")
    .bail()
    .custom((value) => /^\d{1,12}(?:\.\d{1,2})?$/.test(String(value)))
    .withMessage("Price must be a non-negative number with at most 2 decimal places.")
    .toFloat(),

];


exports.inventoryItemPhotoIdRule = [
  param("photoId")
    .isInt({ min: 1 })
    .withMessage("Photo ID must be a positive integer.")
    .toInt(),
];
