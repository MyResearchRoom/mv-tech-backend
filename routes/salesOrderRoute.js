// Sales orders: one per accepted quotation. The sales order also holds the client's purchase order
// (PO number, PO date, received on, PO document, ordered quantities): no separate PO is created.
// Material only; labour & installation is kept on the lines for the work order.
// Mounted at /api/salesOrder (routes/index.js). Used from the Clients screen (Sales Orders tab).

const router = require("express").Router();
const { param, query, body } = require("express-validator");
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const { uploadPoDocument } = require("../middlewares/upload");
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

// the client's purchase order
const clientPoRules = (required) => [
  body("clientPoNumber").optional({ values: "null" }).trim()
    .isLength({ max: 100 }).withMessage("Client PO number must be at most 100 characters"),
  (required ? body("clientPoDate") : body("clientPoDate").optional())
    .notEmpty().withMessage("Client PO date is required").bail()
    .isISO8601().withMessage("Client PO date must be a valid date"),
  body("receivedOn").optional({ values: "falsy" }).isISO8601().withMessage("Received on must be a valid date"),
];

const SOURCES = ["PROJECT", "DIRECT"];
const sourceRule = (field) =>
  field.optional({ values: "falsy" }).toUpperCase().isIn(SOURCES).withMessage(`Quotation source must be ${SOURCES.join(" or ")}`);
const isDirect = (value, { req }) => String(req.body.quotationSource || "").toUpperCase() === "DIRECT";

router.use(authenticate(), checkAccess(MODULE_KEYS.CLIENTS));

router.get(
  "/quotationDraft/:clientId/:quotationId",
  [idParam("clientId", "client"), idParam("quotationId", "quotation"), sourceRule(query("source"))],
  validate,
  controller.getQuotationDraft
);

router.get("/editDraft/:id", [idParam("id", "sales order")], validate, controller.getEditDraft);

router.get(
  "/list",
  [
    optionalIdQuery("clientId", "client"),
    optionalIdQuery("projectId", "project"),
    query("status").optional({ values: "falsy" }).isIn(["DRAFT", "CONFIRMED", "COMPLETED", "CANCELLED"]).withMessage("Invalid status"),
  ],
  validate,
  controller.list
);

router.get("/getById/:id", [idParam("id", "sales order")], validate, controller.getById);

router.get("/:id/document", [idParam("id", "sales order")], validate, controller.getDocument);

router.post(
  "/add",
  uploadPoDocument,
  [
    body("clientId").isInt({ min: 1 }).withMessage("Invalid client id").toInt(),
    sourceRule(body("quotationSource")),
    // PROJECT: quotationId; DIRECT: directQuotationId
    body("quotationId").if((value, meta) => !isDirect(value, meta)).isInt({ min: 1 }).withMessage("Select the quotation").toInt(),
    body("directQuotationId").if(isDirect).isInt({ min: 1 }).withMessage("Select the quotation").toInt(),
    ...clientPoRules(true),
    ...headerRules(true),
  ],
  validate,
  controller.create
);

router.put("/edit/:id", uploadPoDocument, [idParam("id", "sales order"), ...clientPoRules(false), ...headerRules(false)], validate, controller.update);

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
