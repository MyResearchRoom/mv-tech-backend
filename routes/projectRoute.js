const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const { uploadDrawings } = require("../middlewares/upload");
const { MODULE_KEYS } = require("../utils/constants");
const {
  projectIdRule,
  projectListRules,
  projectEstimationIdRule,
  projectDocumentIdRule,
  projectDocumentListRules,
  uploadProjectDrawingsRules,
} = require("../middlewares/clientProjectValidation");
const projectController = require("../controllers/projectController");
const activityLogController = require("../controllers/activityLogController");

// a client's projects are also shown on the Clients screen
const PROJECT_READ_SCREENS = [MODULE_KEYS.PROJECTS, MODULE_KEYS.CLIENTS];
const PROJECT_DOC_READ_SCREENS = [
  MODULE_KEYS.PROJECTS,
  MODULE_KEYS.CLIENTS,
  MODULE_KEYS.DESIGN_DRAWINGS,
];
const PROJECT_DRAWING_SCREENS = [MODULE_KEYS.PROJECTS, MODULE_KEYS.DESIGN_DRAWINGS];

/* ---------- static-prefix routes first (must come before any /:id/... route) ---------- */

router.get(
  "/getAll",
  authenticate(), checkAccess(PROJECT_READ_SCREENS),
  projectListRules,
  validate,
  projectController.getAllProjects
);

router.get(
  "/getById/:id",
  authenticate(), checkAccess(PROJECT_READ_SCREENS),
  projectIdRule,
  validate,
  projectController.getProjectById
);

// one document (with file content) – project drawings or linked prospect documents
router.get(
  "/documents/:docId",
  authenticate(), checkAccess(PROJECT_DOC_READ_SCREENS),
  projectDocumentIdRule,
  validate,
  projectController.getProjectDocumentById
);

// only project-owned documents can be deleted; prospect documents are read-only here
router.delete(
  "/documents/:docId",
  authenticate(), checkAccess(PROJECT_DRAWING_SCREENS),
  projectDocumentIdRule,
  validate,
  projectController.deleteProjectDocument
);

/* ---------- /:id/... routes ---------- */

// BOQ / Estimation tab: every estimation version of the project's tower
router.get(
  "/:id/estimations",
  authenticate(), checkAccess(PROJECT_READ_SCREENS),
  projectIdRule,
  validate,
  projectController.getProjectEstimations
);

// full read-only view of one of those estimations
router.get(
  "/:id/estimations/:estimationId",
  authenticate(), checkAccess(PROJECT_READ_SCREENS),
  projectEstimationIdRule,
  validate,
  projectController.getProjectEstimationById
);

// Quotation tab: every quotation version of the project's tower (approvedForProject marks the accepted one)
router.get(
  "/:id/quotations",
  authenticate(), checkAccess(PROJECT_READ_SCREENS),
  projectIdRule,
  validate,
  projectController.getProjectQuotations
);

// Activity Timeline tab: ?page= &limit=  (newest first)
router.get(
  "/:id/activity",
  authenticate(), checkAccess(PROJECT_READ_SCREENS),
  projectIdRule,
  validate,
  activityLogController.getProjectActivity
);

// Documents tab: ?towerId= &searchTerm= &page= &limit=
router.get(
  "/:id/documents",
  authenticate(), checkAccess(PROJECT_DOC_READ_SCREENS),
  projectDocumentListRules,
  validate,
  projectController.getProjectDocuments
);

// multipart field "drawings" (max 5, 5 MB each), optional body.towerId
// uploadDrawings (multer) must run before the body validation rules
router.post(
  "/:id/drawings",
  authenticate(), checkAccess(PROJECT_DRAWING_SCREENS),
  uploadDrawings,
  uploadProjectDrawingsRules,
  validate,
  projectController.uploadProjectDrawings
);

module.exports = router;
