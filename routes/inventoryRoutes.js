const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const { validate } = require("../middlewares/validations");
const {
  createInventoryItemRules,
  addInventoryStockRules,
  changeInventoryItemStatusRules,
  inventoryItemIdRule,
  inventoryListRules,
  inventoryStockQueryRules,
  updateInventoryStockRules,
  updateInventoryItemRules,
  inventoryItemPhotoIdRule,
} = require("../middlewares/inventoryValidation");
const inventoryController = require("../controllers/inventoryController");
const { uploadInventoryDocument, uploadInventoryPhotos } = require("../middlewares/upload");
const checkAccess = require("../middlewares/checkAccess");
const { MODULE_KEYS } = require("../utils/constants");

router.post(
  "/add",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  uploadInventoryPhotos,
  createInventoryItemRules,
  validate,
  inventoryController.addInventoryItem
);

router.get(
  "/getAllInventoryItems",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  inventoryListRules,
  validate,
  inventoryController.getAllInventoryItems
);

router.get(
  "/getInventoryItemById/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  inventoryItemIdRule,
  validate,
  inventoryController.getInventoryItemById
);

router.put(
  "/edit/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  uploadInventoryPhotos,
  updateInventoryItemRules,
  validate,
  inventoryController.updateInventoryItem
);

router.patch(
  "/changeInventoryItemStatus/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  changeInventoryItemStatusRules,
  validate,
  inventoryController.changeInventoryItemStatus
);

router.delete(
  "/deleteInventoryItem/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  inventoryItemIdRule,
  validate,
  inventoryController.deleteInventoryItem
);

router.post(
  "/addInventoryStock",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  uploadInventoryDocument,
  addInventoryStockRules,
  validate,
  inventoryController.addInventoryStock
);

router.put(
  "/updateInventoryStock/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  uploadInventoryDocument,
  updateInventoryStockRules,
  validate,
  inventoryController.updateInventoryStock
);

router.get(
  "/getLatestInventoryStock",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  inventoryStockQueryRules,
  validate,
  inventoryController.getLatestInventoryStock
);

router.get(
  "/getInventoryStockByItemId/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  inventoryItemIdRule,
  inventoryStockQueryRules,
  validate,
  inventoryController.getInventoryStockByItemId
);

router.delete(
  "/deleteInventryStockEntry/:id",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  inventoryController.deleteInventoryStockEntry
);

router.delete(
  "/deleteInventoryItemPhoto/:photoId",
  authenticate(), checkAccess(MODULE_KEYS.INVENTORY_GRN),
  inventoryItemPhotoIdRule,
  validate,
  inventoryController.deleteInventoryItemPhoto
);

module.exports = router;
