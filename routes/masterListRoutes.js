const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const { validate } = require("../middlewares/validations");
const {
  createMasterListRules,
  updateMasterListRules,
  masterListIdRule,
  masterListListRules,
  masterListPhotoIdRule,
} = require("../middlewares/masterListValidation");
const masterListController = require("../controllers/masterListController");
// same rules as inventory photos: field "photos", JPG/PNG/WEBP, max 5 files, 5 MB each
const { uploadInventoryPhotos: uploadMasterListPhotos, uploadExcelFile } = require("../middlewares/upload");
const { ADMIN, DESIGN_HEAD, INVENTORY_MANAGER, PROJECT_MANAGER, ACCOUNT_MANAGER, CLIENT_MANAGER } = require("../utils/constants");

const ALL_ROLES = [ADMIN, DESIGN_HEAD, INVENTORY_MANAGER, PROJECT_MANAGER, ACCOUNT_MANAGER, CLIENT_MANAGER];

router.post(
  "/add",
  authenticate(ALL_ROLES),
  uploadMasterListPhotos,
  createMasterListRules,
  validate,
  masterListController.addMasterList
);

// Excel bulk import: multipart/form-data with one .xlsx file in the 'file' field
router.post(
  "/bulkAdd",
  authenticate(ALL_ROLES),
  uploadExcelFile,
  masterListController.bulkAddMasterList
);

router.get(
  "/downloadTemplate",
  authenticate(ALL_ROLES),
  masterListController.downloadMasterListTemplate
);

router.get(
  "/getAllMasterList",
  authenticate(ALL_ROLES),
  masterListListRules,
  validate,
  masterListController.getAllMasterList
);

router.get(
  "/getMasterListById/:id",
  authenticate(ALL_ROLES),
  masterListIdRule,
  validate,
  masterListController.getMasterListById
);

router.put(
  "/edit/:id",
  authenticate(ALL_ROLES),
  uploadMasterListPhotos,
  updateMasterListRules,
  validate,
  masterListController.updateMasterList
);

router.delete(
  "/delete/:id",
  authenticate(ALL_ROLES),
  masterListIdRule,
  validate,
  masterListController.deleteMasterList
);

router.delete(
  "/deletePhoto/:photoId",
  authenticate(ALL_ROLES),
  masterListPhotoIdRule,
  validate,
  masterListController.deleteMasterListPhoto
);

module.exports = router;
