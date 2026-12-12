// Sales orders: one per client purchase order, lines copied from the PO.
// Mounted at /api/salesOrder (routes/index.js). Used from the Clients screen (Sales Orders tab).

const router = require("express").Router();
const { param, query, body } = require("express-validator");
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const { MODULE_KEYS } = require("../utils/constants");
const controller = require("../controllers/salesOrderController");

const idParam = (name, label) => param(name).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();
const optionalIdQuery = (name, label) =>
  query(name).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();
const optionalText = (name, label, max) =>
  body(name).optional({ values: "null" }).isString().withMessage(`${label} must be text`).bail()
    .trim().isLength({ max }).withMessage(`${label} must be at most ${max} characters`);
const requiredText = (name, label, max, required) =>
  (required ? body(name) : body(name).optional())
    .isString().withMessage(`${label} is required`).bail()
    .trim().notEmpty().withMessage(`${label} is required`).bail()
    .isLength({ max }).withMessage(`${label} must be at most ${max} characters`);

const headerRules = (required) => [
  (required ? body("soDate") : body("soDate").optional())
    .notEmpty().withMessage("Order date is required").bail()
    .isISO8601().withMessage("Order date must be a valid date"),
  // master_dropdown_values id (BILL_TYPE); empty / null clears it
  body("billTypeId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("Invalid bill type").toInt(),
  optionalText("paymentTerm", "Payment term", 255),
  optionalText("grLrNo", "GR / LR no.", 100),
  optionalText("destination", "Destination", 150),
  requiredText("billingName", "Customer name", 255, required),
  requiredText("billingAddress", "Billing address", 2000, required),
  body("billingGstin").optional({ values: "falsy" }).trim().customSanitizer((value) => String(value).toUpperCase())
    .matches(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/).withMessage("Enter a valid 15-character GSTIN"),
  optionalText("contactPerson", "Contact person", 150),
  optionalText("shippingName", "Ship to", 255),
  requiredText("shippingAddress", "Shipping address", 2000, required),
  optionalText("remarks", "Remarks", 2000),
  optionalText("termsAndConditions", "Terms and conditions", 5000),
];

router.use(authenticate(), checkAccess(MODULE_KEYS.CLIENTS));

router.get("/draft/:purchaseOrderId", [idParam("purchaseOrderId", "purchase order")], validate, controller.getDraft);

router.get(
  "/list",
  [
    optionalIdQuery("clientId", "client"),
    optionalIdQuery("projectId", "project"),
    optionalIdQuery("purchaseOrderId", "purchase order"),
    query("status").optional({ values: "falsy" }).isIn(["DRAFT", "CONFIRMED", "COMPLETED", "CANCELLED"]).withMessage("Invalid status"),
  ],
  validate,
  controller.list
);

router.get("/getById/:id", [idParam("id", "sales order")], validate, controller.getById);

router.post(
  "/add",
  [body("purchaseOrderId").isInt({ min: 1 }).withMessage("Select the purchase order").toInt(), ...headerRules(true)],
  validate,
  controller.create
);

router.put("/edit/:id", [idParam("id", "sales order"), ...headerRules(false)], validate, controller.update);

router.patch("/confirm/:id", [idParam("id", "sales order")], validate, controller.confirm);
router.patch("/complete/:id", [idParam("id", "sales order")], validate, controller.complete);
router.patch(
  "/cancel/:id",
  [
    idParam("id", "sales order"),
    body("reason").isString().withMessage("Enter the reason for cancelling").bail()
      .trim().notEmpty().withMessage("Enter the reason for cancelling").bail()
      .isLength({ max: 500 }).withMessage("Reason must be at most 500 characters"),
  ],
  validate,
  controller.cancel
);

module.exports = router;
