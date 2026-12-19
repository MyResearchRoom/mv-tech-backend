const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const checkAccess = require("../middlewares/checkAccess");
const { requireRoles } = require("../middlewares/requireRoles");
const { requireCompanyScope } = require("../utils/companyScope");
const { validate } = require("../middlewares/validations");
const { uploadInventoryDocument } = require("../middlewares/upload");
const {
  itemIdParamRule,
  idParamRule,
  poIdParamRule,
  stockListRules,
  ledgerListRules,
  warehouseListRules,
  createWarehouseRules,
  updateWarehouseRules,
  updateSettingsRules,
  grnListRules,
  createGrnRules,
  updateGrnRules,
  cancelReasonRule,
  purchaseReturnListRules,
  createPurchaseReturnRules,
  reservationListRules,
  createReservationRules,
  materialIssueListRules,
  createMaterialIssueRules,
} = require("../middlewares/inventoryValidation");
const inventoryController = require("../controllers/inventoryController");
const { ADMIN, ACCOUNT_MANAGER, INVENTORY_MANAGER, PROJECT_MANAGER, MODULE_KEYS } = require("../utils/constants");

const READ_CROSS_SCREENS = [MODULE_KEYS.INVENTORY_GRN, MODULE_KEYS.PROCUREMENT, MODULE_KEYS.EXECUTION];

const VIEW_ROLES = [ADMIN, ACCOUNT_MANAGER, INVENTORY_MANAGER, PROJECT_MANAGER];
const INVENTORY_OPS_ROLES = [ADMIN, INVENTORY_MANAGER];

router.use(authenticate());

router.get("/summary", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, inventoryController.getSummary);
router.get("/stock", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, stockListRules, validate, inventoryController.getStock);
router.get("/stock/:itemId", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, itemIdParamRule, validate, inventoryController.getStockByItemId);

router.get("/ledger", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, ledgerListRules, validate, inventoryController.getLedger);
router.get("/ledger/export", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, ledgerListRules, validate, inventoryController.exportLedger);

router.get("/warehouses", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, warehouseListRules, validate, inventoryController.getWarehouses);
router.post("/warehouses", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(INVENTORY_OPS_ROLES), requireCompanyScope, createWarehouseRules, validate, inventoryController.createWarehouse);
router.put("/warehouses/:id", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(INVENTORY_OPS_ROLES), requireCompanyScope, updateWarehouseRules, validate, inventoryController.updateWarehouse);

router.get("/settings", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, inventoryController.getSettings);
router.put("/settings", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles([ADMIN]), requireCompanyScope, updateSettingsRules, validate, inventoryController.updateSettings);

// GRNs (note: multipart upload routes run multer before requireCompanyScope so req.body.companyId is available)
router.get("/grns", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, grnListRules, validate, inventoryController.getGrns);
router.get("/grns/from-po/:poId", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, poIdParamRule, validate, inventoryController.getGrnFromPo);
router.get("/grns/:id/delivery-challan", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.getGrnDeliveryChallan);
router.get("/grns/:id", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.getGrnById);
router.post(
  "/grns",
  checkAccess(MODULE_KEYS.INVENTORY_GRN),
  requireRoles(INVENTORY_OPS_ROLES),
  uploadInventoryDocument,
  requireCompanyScope,
  createGrnRules,
  validate,
  inventoryController.createGrn
);
router.put(
  "/grns/:id",
  checkAccess(MODULE_KEYS.INVENTORY_GRN),
  requireRoles(INVENTORY_OPS_ROLES),
  uploadInventoryDocument,
  requireCompanyScope,
  updateGrnRules,
  validate,
  inventoryController.updateGrn
);
router.post("/grns/:id/submit", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(INVENTORY_OPS_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.submitGrn);
router.post("/grns/:id/cancel", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles([ADMIN]), requireCompanyScope, idParamRule, cancelReasonRule, validate, inventoryController.cancelGrn);

// Purchase Returns
router.get("/purchase-returns", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, purchaseReturnListRules, validate, inventoryController.getPurchaseReturns);
router.get("/purchase-returns/:id", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.getPurchaseReturnById);
router.post("/purchase-returns", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(INVENTORY_OPS_ROLES), requireCompanyScope, createPurchaseReturnRules, validate, inventoryController.createPurchaseReturn);
router.post("/purchase-returns/:id/submit", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(INVENTORY_OPS_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.submitPurchaseReturn);
router.post("/purchase-returns/:id/cancel", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles([ADMIN]), requireCompanyScope, idParamRule, cancelReasonRule, validate, inventoryController.cancelPurchaseReturn);

// Stock Reservations
const RESERVATION_ROLES = [ADMIN, INVENTORY_MANAGER, PROJECT_MANAGER];
router.get("/reservations", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, reservationListRules, validate, inventoryController.getReservations);
router.post("/reservations", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(RESERVATION_ROLES), requireCompanyScope, createReservationRules, validate, inventoryController.createReservation);
router.post("/reservations/:id/release", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(RESERVATION_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.releaseReservation);

// Material Issues
router.get("/material-issues", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, materialIssueListRules, validate, inventoryController.getMaterialIssues);
router.get("/material-issues/:id", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.getMaterialIssueById);
router.get("/material-issues/:id/delivery-challan", checkAccess(READ_CROSS_SCREENS), requireRoles(VIEW_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.getMaterialIssueDeliveryChallan);
router.post("/material-issues", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(INVENTORY_OPS_ROLES), requireCompanyScope, createMaterialIssueRules, validate, inventoryController.createMaterialIssue);
router.post("/material-issues/:id/submit", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles(INVENTORY_OPS_ROLES), requireCompanyScope, idParamRule, validate, inventoryController.submitMaterialIssue);
router.post("/material-issues/:id/cancel", checkAccess(MODULE_KEYS.INVENTORY_GRN), requireRoles([ADMIN]), requireCompanyScope, idParamRule, cancelReasonRule, validate, inventoryController.cancelMaterialIssue);

module.exports = router;
