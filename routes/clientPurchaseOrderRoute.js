// Client purchase orders: one per accepted quotation, rates from the quotation, quantities editable.
// The quotation is a project quotation (quotationSource PROJECT, quotationId) or a direct quotation
// of the Quotations page (quotationSource DIRECT, directQuotationId).
// Mounted at /api/clientPurchaseOrder (routes/index.js). Used from the Clients screen.

const router = require("express").Router();
const { param, query, body } = require("express-validator");
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const { uploadPoDocument } = require("../middlewares/upload");
const { MODULE_KEYS } = require("../utils/constants");
const controller = require("../controllers/clientPurchaseOrderController");

const idParam = (name, label) => param(name).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();
const optionalIdQuery = (name, label) =>
  query(name).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();
const optionalDate = (name, label) =>
  body(name).optional({ values: "falsy" }).isISO8601().withMessage(`${label} must be a valid date`);

const headerRules = (required) => [
  body("clientPoNumber").optional({ values: "null" }).trim()
    .isLength({ max: 100 }).withMessage("Client PO number must be at most 100 characters"),
  (required ? body("clientPoDate") : body("clientPoDate").optional())
    .notEmpty().withMessage("Client PO date is required")
    .bail()
    .isISO8601().withMessage("Client PO date must be a valid date"),
  optionalDate("receivedOn", "Received on"),
  body("deliveryLocation").optional({ values: "null" }).isLength({ max: 500 }).withMessage("Delivery location is too long"),
];

const SOURCES = ["PROJECT", "DIRECT"];
const sourceRule = (field) =>
  field.optional({ values: "falsy" }).toUpperCase().isIn(SOURCES).withMessage(`Quotation source must be ${SOURCES.join(" or ")}`);
const isDirect = (value, { req }) => String(req.body.quotationSource || "").toUpperCase() === "DIRECT";

router.use(authenticate(), checkAccess(MODULE_KEYS.CLIENTS));

router.get(
  "/draft/:clientId/:quotationId",
  [idParam("clientId", "client"), idParam("quotationId", "quotation"), sourceRule(query("source"))],
  validate,
  controller.getDraft
);

router.get(
  "/list",
  [
    optionalIdQuery("clientId", "client"),
    optionalIdQuery("projectId", "project"),
    optionalIdQuery("quotationId", "quotation"),
    optionalIdQuery("directQuotationId", "quotation"),
    sourceRule(query("quotationSource")),
  ],
  validate,
  controller.list
);

router.get("/getById/:id", [idParam("id", "purchase order")], validate, controller.getById);

router.get("/:id/document", [idParam("id", "purchase order")], validate, controller.getDocument);

router.post(
  "/add",
  uploadPoDocument,
  [
    body("clientId").isInt({ min: 1 }).withMessage("Invalid client id").toInt(),
    sourceRule(body("quotationSource")),
    // PROJECT: quotationId; DIRECT: directQuotationId
    body("quotationId").if((value, meta) => !isDirect(value, meta)).isInt({ min: 1 }).withMessage("Invalid quotation id").toInt(),
    body("directQuotationId").if(isDirect).isInt({ min: 1 }).withMessage("Invalid quotation id").toInt(),
    ...headerRules(true),
  ],
  validate,
  controller.create
);

router.put(
  "/edit/:id",
  uploadPoDocument,
  [idParam("id", "purchase order"), ...headerRules(false)],
  validate,
  controller.update
);

router.delete("/delete/:id", [idParam("id", "purchase order")], validate, controller.remove);

module.exports = router;
