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
const checkAccess = require("../middlewares/checkAccess");
const { MODULE_KEYS } = require("../utils/constants");

// add / edit / delete / import: Inventory & GRN (Item Master tab)
// read: also the estimation screens, which pick master list items
const MASTER_LIST_READ_SCREENS = [MODULE_KEYS.INVENTORY_GRN, MODULE_KEYS.PROSPECTS, MODULE_KEYS.BOQ_ESTIMATION];

router.post(
  "/add",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  uploadMasterListPhotos,
  createMasterListRules,
  validate,
  masterListController.addMasterList
);

// Excel bulk import: multipart/form-data with one .xlsx file in the 'file' field
router.post(
  "/bulkAdd",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  uploadExcelFile,
  masterListController.bulkAddMasterList
);

router.get(
  "/downloadTemplate",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  masterListController.downloadMasterListTemplate
);

router.get(
  "/getAllMasterList",
  authenticate(), checkAccess(MASTER_LIST_READ_SCREENS),
  masterListListRules,
  validate,
  masterListController.getAllMasterList
);

router.get(
  "/getMasterListById/:id",
  authenticate(), checkAccess(MASTER_LIST_READ_SCREENS),
  masterListIdRule,
  validate,
  masterListController.getMasterListById
);

router.put(
  "/edit/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  uploadMasterListPhotos,
  updateMasterListRules,
  validate,
  masterListController.updateMasterList
);

router.delete(
  "/delete/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  masterListIdRule,
  validate,
  masterListController.deleteMasterList
);

router.delete(
  "/deletePhoto/:photoId",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  masterListPhotoIdRule,
  validate,
  masterListController.deleteMasterListPhoto
);

module.exports = router;
