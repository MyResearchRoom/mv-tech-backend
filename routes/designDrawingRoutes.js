const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { validate } = require("../middlewares/validations");
const {
  uploadDesignDrawingBatch,
  uploadDesignDrawingRevision,
} = require("../middlewares/upload");
const { MODULE_KEYS } = require("../utils/constants");
const {
  listProjectsRules,
  prospectDrawingsRules,
  drawingIdRule,
  fileIdRule,
  createBatchRules,
  reviseDrawingRules,
  approveDrawingRules,
  rejectDrawingRules,
} = require("../middlewares/designDrawingValidation");
const designDrawingController = require("../controllers/designDrawingController");

router.use(authenticate());
router.use(checkAccess(MODULE_KEYS.DESIGN_DRAWINGS));

router.get("/meta", designDrawingController.getMeta);

router.get(
  "/projects",
  listProjectsRules,
  validate,
  designDrawingController.listProjects
);

router.get(
  "/projects/:prospectId/drawings",
  prospectDrawingsRules,
  validate,
  designDrawingController.getProjectDrawings
);

router.get(
  "/drawings/:id",
  drawingIdRule,
  validate,
  designDrawingController.getDrawingById
);

router.post(
  "/drawings/batch",
  uploadDesignDrawingBatch,
  createBatchRules,
  validate,
  designDrawingController.createBatch
);

router.post(
  "/drawings/:id/revise",
  uploadDesignDrawingRevision,
  reviseDrawingRules,
  validate,
  designDrawingController.reviseDrawing
);

router.post(
  "/drawings/:id/approve",
  approveDrawingRules,
  validate,
  designDrawingController.approveDrawing
);

router.post(
  "/drawings/:id/reject",
  rejectDrawingRules,
  validate,
  designDrawingController.rejectDrawing
);

router.get(
  "/files/:fileId",
  fileIdRule,
  validate,
  designDrawingController.getFile
);

module.exports = router;
