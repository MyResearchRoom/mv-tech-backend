// Work orders: the client's installation work order of a project, against a confirmed sales order.
// Installation by the sales order's company or another company (transferred).
// Mounted at /api/workOrder (routes/index.js). Used from the Projects screen (Work Orders tab).
//
// Flow: add/edit (draft) → submit → approve | reject (admin) → issued. The flow ends at issued.
//       cancel (draft / submitted)
// Contractor work orders (after issue): part of the work given to a contractor, with its own lines and approval.

const router = require("express").Router();
const { param, query, body } = require("express-validator");
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const { uploadWoDocument } = require("../middlewares/upload");
const { MODULE_KEYS, ADMIN } = require("../utils/constants");
const controller = require("../controllers/workOrderController");

const STATUSES = ["DRAFT", "SUBMITTED", "ISSUED", "CANCELLED"];

const normalizeRoleName = (value) => (typeof value === "string" ? value.trim().replace(/[\s_]+/g, "_").toUpperCase() : "");
// approving a work order is for admins
const requireAdmin = (req, res, next) => {
  if (normalizeRoleName(req.user?.roleDetails?.name || req.user?.role) === ADMIN) return next();
  return res.status(403).json({ success: false, message: "Only an admin can approve." });
};

const idParam = (name, label) => param(name).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();
const optionalIdQuery = (name, label) =>
  query(name).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();
const optionalText = (name, label, max) =>
  body(name).optional({ values: "null" }).isString().withMessage(`${label} must be text`).bail()
    .trim().isLength({ max }).withMessage(`${label} must be at most ${max} characters`);
const requiredText = (name, label, max) =>
  body(name).isString().withMessage(`${label} is required`).bail()
    .trim().notEmpty().withMessage(`${label} is required`).bail()
    .isLength({ max }).withMessage(`${label} must be at most ${max} characters`);
const date = (name, label) =>
  body(name).notEmpty().withMessage(`${label} is required`).bail().isISO8601().withMessage(`${label} must be a valid date`);
const optionalDate = (name, label) =>
  body(name).optional({ values: "falsy" }).isISO8601().withMessage(`${label} must be a valid date`);
const optionalNumber = (name, label, min, max) =>
  body(name).optional({ values: "falsy" }).isFloat({ min, max }).withMessage(`${label} must be between ${min} and ${max}`);
const reason = (label) => requiredText("reason", label, 500);

// multipart form (the lines arrive as a JSON string and are checked in the service)
const formRules = [
  body("installationCompanyId").isInt({ min: 1 }).withMessage("Select the company responsible for installation").toInt(),
  requiredText("clientWoNumber", "Client WO no.", 100),
  date("clientWoDate", "Client WO date"),
  optionalDate("woReceivedOn", "WO received on"),
  date("woDate", "Work order date"),
  optionalDate("completionDate", "Completion date"),
  optionalText("paymentTerms", "Payment terms", 2000),
  optionalText("scopeOfWork", "Scope of work", 5000),
  optionalText("remarks", "Remarks", 2000),
  body("items").notEmpty().withMessage("Select at least one installation line"),
];

// contractor work order (JSON body; quantities against the work order are checked in the service)
const contractorOrderRules = [
  date("coDate", "Work order date"),
  date("startDate", "Start date"),
  date("completionDate", "Completion date"),
  optionalNumber("gstRate", "GST %", 0, 28),
  optionalText("paymentTerms", "Payment terms", 2000),
  optionalText("scopeOfWork", "Scope of work", 5000),
  optionalText("terms", "Terms", 10000),
  body("items").isArray({ min: 1 }).withMessage("Enter the quantity to give for at least one line"),
  body("items.*.workOrderItemId").isInt({ min: 1 }).withMessage("Invalid work order line"),
  body("items.*.quantity").isFloat({ gt: 0 }).withMessage("Quantity must be more than 0"),
  body("items.*.rate").isFloat({ gt: 0, max: 999999999 }).withMessage("Enter the contractor rate"),
  optionalNumber("items.*.gstRate", "GST %", 0, 28),
];

const id = idParam("id", "work order");

router.use(authenticate(), checkAccess(MODULE_KEYS.PROJECTS));

/* ---------- reads ---------- */
router.get("/sources/:projectId", [idParam("projectId", "project"), optionalIdQuery("excludeWorkOrderId", "work order")], validate, controller.sources);
router.get("/companies", controller.companies);
router.get(
  "/list",
  [
    optionalIdQuery("projectId", "project"),
    optionalIdQuery("salesOrderId", "sales order"),
    optionalIdQuery("companyId", "company"),
    query("status").optional({ values: "falsy" }).isIn(STATUSES).withMessage("Invalid status"),
  ],
  validate,
  controller.list
);
router.get("/getById/:id", [id], validate, controller.getById);
router.get("/:id/document", [id], validate, controller.getDocument);

/* ---------- create / edit (draft): multipart, optional "document" = the client's WO ---------- */
router.post(
  "/add",
  uploadWoDocument,
  [body("salesOrderId").isInt({ min: 1 }).withMessage("Select the sales order").toInt(), ...formRules],
  validate,
  controller.create
);
router.put("/edit/:id", uploadWoDocument, [id, ...formRules], validate, controller.update);

/* ---------- status ---------- */
router.patch("/submit/:id", [id], validate, controller.submit);
router.patch("/approve/:id", requireAdmin, [id], validate, controller.approve);
router.patch("/reject/:id", requireAdmin, [id, reason("Reason for rejecting")], validate, controller.reject);
router.patch("/cancel/:id", [id, reason("Reason for cancelling")], validate, controller.cancel);

/* ---------- contractor work orders ---------- */
const coId = idParam("coId", "contractor work order");
router.post("/:id/contractorOrders", [id, ...contractorOrderRules], validate, controller.saveContractorOrder);
router.put("/:id/contractorOrders/:coId", [id, coId, ...contractorOrderRules], validate, controller.saveContractorOrder);
router.patch(
  "/:id/contractorOrders/:coId/:action",
  [id, coId, param("action").isIn(["submit", "approve", "reject", "cancel"]).withMessage("Invalid action")],
  validate,
  controller.contractorOrderAction
);

module.exports = router;
