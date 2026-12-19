const { body, param, query } = require("express-validator");

const optional = { checkFalsy: true };

exports.companyIdQueryRule = [
  query("companyId")
    .optional(optional)
    .isInt({ min: 1 })
    .withMessage("Valid companyId is required.")
    .toInt(),
];

exports.listProjectsRules = [
  query("companyId")
    .notEmpty().withMessage("companyId is required.").bail()
    .isInt({ min: 1 }).withMessage("Valid companyId is required.").toInt(),
  query("searchTerm")
    .optional(optional)
    .isString().trim().isLength({ max: 150 }),
];

exports.prospectDrawingsRules = [
  param("prospectId")
    .isInt({ min: 1 }).withMessage("Valid prospectId is required.").toInt(),
  ...exports.companyIdQueryRule,
];

exports.drawingIdRule = [
  param("id")
    .isInt({ min: 1 }).withMessage("Valid drawing ID is required.").toInt(),
  ...exports.companyIdQueryRule,
];

exports.fileIdRule = [
  param("fileId")
    .isInt({ min: 1 }).withMessage("Valid file ID is required.").toInt(),
  ...exports.companyIdQueryRule,
];

exports.createBatchRules = [
  body("companyId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("Valid companyId is required.").toInt(),
  body("prospectId")
    .notEmpty().withMessage("Prospect is required.").bail()
    .isInt({ min: 1 }).withMessage("Valid prospectId is required.").toInt(),
  body("towerId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("Valid towerId is required.").toInt(),
  body("tower")
    .optional(optional)
    .isString().trim().isLength({ max: 100 }),
  body("drawingTypeId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("Valid drawingTypeId is required.").toInt(),
  body("drawingType")
    .optional(optional)
    .isString().trim().isLength({ max: 150 }),
  body("changeNotes")
    .optional({ nullable: true })
    .isString().trim().isLength({ max: 2000 })
    .withMessage("Change notes must be 2000 characters or fewer."),
  body("entries")
    .notEmpty().withMessage("Add at least one drawing.")
    .custom((value) => {
      let parsed = value;
      if (typeof value === "string") {
        try {
          parsed = JSON.parse(value);
        } catch {
          throw new Error("Invalid entries payload.");
        }
      }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error("Add at least one drawing.");
      }
      if (parsed.length > 30) {
        throw new Error("Upload at most 30 drawings per batch.");
      }
      return true;
    }),
];

exports.reviseDrawingRules = [
  param("id")
    .isInt({ min: 1 }).withMessage("Valid drawing ID is required.").toInt(),
  body("companyId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("Valid companyId is required.").toInt(),
  body("issuePurpose")
    .not().exists()
    .withMessage("issuePurpose is no longer supported; stage progression is automatic."),
  body("title")
    .trim()
    .notEmpty().withMessage("Drawing title is required.").bail()
    .isLength({ max: 255 }).withMessage("Drawing title must be 255 characters or fewer."),
  body("changeNotes")
    .trim()
    .notEmpty().withMessage("Change notes are required.").bail()
    .isLength({ max: 2000 }).withMessage("Change notes must be 2000 characters or fewer."),
  body("keepDwg")
    .optional({ nullable: true })
    .isIn(["true", "false", true, false]),
];

exports.approveDrawingRules = [
  param("id")
    .isInt({ min: 1 }).withMessage("Valid drawing ID is required.").toInt(),
  body("companyId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("Valid companyId is required.").toInt(),
  body("revisionId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("Valid revisionId is required.").toInt(),
  body("issueAsGfc")
    .not().exists()
    .withMessage("issueAsGfc is no longer supported; approval moves the drawing automatically."),
  body("remarks")
    .optional({ nullable: true })
    .isString().trim().isLength({ max: 500 })
    .withMessage("Remarks must be 500 characters or fewer."),
];

exports.rejectDrawingRules = [
  param("id")
    .isInt({ min: 1 }).withMessage("Valid drawing ID is required.").toInt(),
  body("companyId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("Valid companyId is required.").toInt(),
  body("revisionId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("Valid revisionId is required.").toInt(),
  body("reason")
    .trim()
    .notEmpty().withMessage("Reason for rejection is required.").bail()
    .isLength({ max: 500 }).withMessage("Reason must be 500 characters or fewer."),
];
