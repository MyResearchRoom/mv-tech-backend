const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const { MODULE_KEYS } = require("../utils/constants");
const {
  prospectIdParamRule,
  convertProspectRules,
  clientIdRule,
  clientListRules,
  clientQuotationIdRule,
} = require("../middlewares/clientProjectValidation");
const clientController = require("../controllers/clientController");
const clientDocumentController = require("../controllers/clientDocumentController");
const activityLogController = require("../controllers/activityLogController");
const { uploadClientDocument } = require("../middlewares/upload");
const { param, query, body } = require("express-validator");

const documentIdRules = [
  param("id").isInt({ min: 1 }).withMessage("Invalid client id").toInt(),
  param("documentId").isInt({ min: 1 }).withMessage("Invalid document id").toInt(),
];
const optionalIdQuery = (name, label) =>
  query(name).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`Invalid ${label} id`).toInt();

// Conversion starts from the prospect screen; the Clients screen can use it too.
const CONVERT_SCREENS = [MODULE_KEYS.PROSPECTS, MODULE_KEYS.CLIENTS];

// ---------- convert prospect: legal entity -> client, tower (accepted quotation) -> project ----------

router.get(
  "/convert/preview/:prospectId",
  authenticate(), checkAccess(CONVERT_SCREENS),
  prospectIdParamRule,
  validate,
  clientController.getConversionPreview
);

router.post(
  "/convert/:prospectId",
  authenticate(), checkAccess(CONVERT_SCREENS),
  prospectIdParamRule,
  convertProspectRules,
  validate,
  clientController.convertProspect
);

// ---------- clients ----------

router.get(
  "/getAll",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  clientListRules,
  validate,
  clientController.getAllClients
);

router.get(
  "/getById/:id",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  clientIdRule,
  validate,
  clientController.getClientById
);

// Approved Quotation tab: every quotation of the client's project towers
router.get(
  "/:id/quotations",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  clientIdRule,
  validate,
  clientController.getClientQuotations
);

// full read-only view of one of those quotations (+ revisions, reference BOQ items)
router.get(
  "/:id/quotations/:quotationId",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  clientQuotationIdRule,
  validate,
  clientController.getClientQuotationById
);

// ---------- Activity Timeline tab: the client's rows + its projects' rows (?projectId= &page= &limit=) ----------

router.get(
  "/:id/activity",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  [...clientIdRule, optionalIdQuery("projectId", "project")],
  validate,
  activityLogController.getClientActivity
);

// ---------- Documents tab (client_documents; PO documents are added from the purchase order) ----------

router.get(
  "/:id/documents",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  [
    ...clientIdRule,
    optionalIdQuery("projectId", "project"),
    optionalIdQuery("documentTypeId", "document type"),
    optionalIdQuery("sourceId", "source"),
  ],
  validate,
  clientDocumentController.list
);

router.get(
  "/:id/documents/:documentId/file",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  documentIdRules,
  validate,
  clientDocumentController.getFile
);

router.post(
  "/:id/documents",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  uploadClientDocument,
  [
    ...clientIdRule,
    body("sourceId").isInt({ min: 1 }).withMessage("Select the source").toInt(),
    body("documentTypeId").isInt({ min: 1 }).withMessage("Select the document type").toInt(),
    body("documentDate").optional({ values: "falsy" }).isISO8601().withMessage("Document date must be a valid date"),
    body("projectId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("Invalid project id").toInt(),
    body("remarks").optional({ values: "null" }).isLength({ max: 255 }).withMessage("Remarks must be at most 255 characters"),
  ],
  validate,
  clientDocumentController.create
);

router.delete(
  "/:id/documents/:documentId",
  authenticate(), checkAccess(MODULE_KEYS.CLIENTS),
  documentIdRules,
  validate,
  clientDocumentController.remove
);

module.exports = router;
