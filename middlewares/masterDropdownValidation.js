const { body, param, query } = require("express-validator");
const { MASTER_TYPE_CODES } = require("../utils/constants");

const optional = { checkFalsy: true };
const TYPE_CODES = Object.values(MASTER_TYPE_CODES);
const TYPE_CODE_MESSAGE = `Type code must be one of: ${TYPE_CODES.join(", ")}.`;

exports.masterDropdownIdRule = [
  param("id")
    .isInt({ min: 1 })
    .withMessage("Master dropdown value ID must be a positive integer.")
    .toInt(),
];

exports.createMasterDropdownRules = [
  body("typeCode")
    .trim()
    .notEmpty().withMessage("Type code is required.").bail()
    .toUpperCase()
    .isIn(TYPE_CODES).withMessage("Invalid type code"),
  body("name")
    .trim()
    .notEmpty().withMessage("Name is required.").bail()
    .isLength({ max: 150 }).withMessage("Name must be 150 characters or fewer."),
  body("description")
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 255 }).withMessage("Description must be 255 characters or fewer."),
];

exports.updateMasterDropdownRules = [
  ...exports.masterDropdownIdRule,
  body("typeCode")
    .not().exists()
    .withMessage("Type code cannot be changed. Create a new value instead."),
  body().custom((value) => {
    if (!["name", "description"].some((field) =>
      Object.prototype.hasOwnProperty.call(value || {}, field))) {
      throw new Error("Provide at least one field to update: name or description.");
    }
    return true;
  }),
  body("name")
    .optional()
    .trim()
    .notEmpty().withMessage("Name cannot be empty.").bail()
    .isLength({ max: 150 }).withMessage("Name must be 150 characters or fewer."),
  body("description")
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 255 }).withMessage("Description must be 255 characters or fewer."),
];

exports.masterDropdownListRules = [
  query("typeCode")
    .optional(optional)
    .trim()
    .toUpperCase()
    .isIn(TYPE_CODES).withMessage("Invalid type code"),
  query("searchTerm")
    .optional(optional)
    .trim()
    .isLength({ max: 150 }).withMessage("Search term must be 150 characters or fewer."),
];
