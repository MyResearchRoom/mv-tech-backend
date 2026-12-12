// Work orders: installation work of a project (own team or another company), against a confirmed sales order.
// Mounted at /api/workOrder (routes/index.js). Used from the Projects screen (Work Orders tab).

const router = require("express").Router();
const { param, query, body } = require("express-validator");
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const { MODULE_KEYS } = require("../utils/constants");
const controller = require("../controllers/workOrderController");

const idParam = (name, label) => param(name).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();
const optionalIdQuery = (name, label) =>
  query(name).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();
const optionalText = (name, label, max) =>
  body(name).optional({ values: "null" }).isString().withMessage(`${label} must be text`).bail()
    .trim().isLength({ max }).withMessage(`${label} must be at most ${max} characters`);
const date = (name, label) =>
  body(name).notEmpty().withMessage(`${label} is required`).bail().isISO8601().withMessage(`${label} must be a valid date`);

const formRules = [
  body("issuedToType").isIn(["INTERNAL", "INSTALLATION_CONTRACTOR", "SUPPLY_INSTALL_CONTRACTOR"]).withMessage("Select who the work order is issued to"),
  date("woDate", "Work order date"),
  date("startDate", "Start date"),
  date("completionDate", "Completion date"),
  body("workLocation").isString().withMessage("Work location is required").bail()
    .trim().notEmpty().withMessage("Work location is required").bail()
    .isLength({ max: 500 }).withMessage("Work location must be at most 500 characters"),
  optionalText("siteContactName", "Site contact", 150),
  optionalText("siteContactPhone", "Site contact phone", 20),
  optionalText("scopeOfWork", "Scope of work", 5000),
  optionalText("teamName", "Team name", 150),
  optionalText("supervisorName", "Supervisor", 150),
  optionalText("supervisorPhone", "Supervisor phone", 20),
  optionalText("contractorName", "Contractor name", 255),
  optionalText("contractorAddress", "Contractor address", 2000),
  optionalText("contactPerson", "Contact person", 150),
  optionalText("contractorPhone", "Contractor phone", 20),
  body("contractorEmail").optional({ values: "falsy" }).trim().isEmail().withMessage("Enter a valid contractor email"),
  optionalText("contractorGstin", "Contractor GSTIN", 15),
  optionalText("contractorPan", "Contractor PAN", 10),
  body("gstRate").optional({ values: "falsy" }).isFloat({ min: 0, max: 28 }).withMessage("GST % must be between 0 and 28"),
  body("retentionPercent").optional({ values: "falsy" }).isFloat({ min: 0, max: 20 }).withMessage("Retention % must be between 0 and 20"),
  optionalText("paymentTerms", "Payment terms", 2000),
  optionalText("penaltyClause", "Penalty clause", 2000),
  optionalText("terms", "Terms and conditions", 5000),
  body("items").isArray({ min: 1 }).withMessage("Select at least one line"),
  body("items.*.salesOrderItemId").isInt({ min: 1 }).withMessage("Invalid sales order line"),
  body("items.*.quantity").isFloat({ gt: 0 }).withMessage("Quantity must be more than 0"),
  body("items.*.materialBy").optional().isIn(["COMPANY", "CONTRACTOR"]).withMessage("Invalid material supplier"),
];

router.use(authenticate(), checkAccess(MODULE_KEYS.PROJECTS));

router.get(
  "/sources/:projectId",
  [idParam("projectId", "project"), optionalIdQuery("excludeWorkOrderId", "work order")],
  validate,
  controller.sources
);

router.get(
  "/list",
  [
    optionalIdQuery("projectId", "project"),
    optionalIdQuery("salesOrderId", "sales order"),
    query("status").optional({ values: "falsy" })
      .isIn(["DRAFT", "ISSUED", "IN_PROGRESS", "COMPLETED", "CLOSED", "CANCELLED"]).withMessage("Invalid status"),
  ],
  validate,
  controller.list
);

router.get("/getById/:id", [idParam("id", "work order")], validate, controller.getById);

router.post(
  "/add",
  [body("salesOrderId").isInt({ min: 1 }).withMessage("Select the sales order").toInt(), ...formRules],
  validate,
  controller.create
);

router.put("/edit/:id", [idParam("id", "work order"), ...formRules], validate, controller.update);

router.put(
  "/progress/:id",
  [
    idParam("id", "work order"),
    body("items").isArray({ min: 1 }).withMessage("Send the executed quantities"),
    body("items.*.id").isInt({ min: 1 }).withMessage("Invalid work order line"),
    body("items.*.executedQty").isFloat({ min: 0 }).withMessage("Executed quantity can't be negative"),
    optionalText("note", "Note", 500),
  ],
  validate,
  controller.updateProgress
);

router.patch(
  "/cancel/:id",
  [
    idParam("id", "work order"),
    body("reason").isString().withMessage("Enter the reason for cancelling").bail()
      .trim().notEmpty().withMessage("Enter the reason for cancelling").bail()
      .isLength({ max: 500 }).withMessage("Reason must be at most 500 characters"),
  ],
  validate,
  controller.cancel
);

// issue | start | complete | close
router.patch(
  "/:step/:id",
  [param("step").isIn(["issue", "start", "complete", "close"]).withMessage("Unknown step"), idParam("id", "work order")],
  validate,
  controller.advance
);

module.exports = router;
