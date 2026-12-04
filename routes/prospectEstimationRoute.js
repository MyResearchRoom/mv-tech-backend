// Prospect estimation (room / floor-wise master list items, versioned).
// Mounted at /api/prospect/estimation (routes/index.js).
// DRAFT is edited in place. Editing a SENT or REJECTED estimation creates the next version.

const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const { validate } = require("../middlewares/validations");
const prospectEstimationController = require("../controllers/prospectEstimationController");
const estimationRules = require("../middlewares/prospectEstimationValidation");
const { ADMIN, DESIGN_HEAD, INVENTORY_MANAGER, PROJECT_MANAGER, ACCOUNT_MANAGER, CLIENT_MANAGER } = require("../utils/constants");

const ESTIMATION_ROLES = [ADMIN, DESIGN_HEAD, INVENTORY_MANAGER, PROJECT_MANAGER, ACCOUNT_MANAGER, CLIENT_MANAGER];

/* ---------------- create ---------------- */

router.post(
    "/add",
    authenticate(ESTIMATION_ROLES),
    estimationRules.createEstimationRules,
    validate,
    prospectEstimationController.createEstimation
);

/* ---------------- reads ---------------- */

// all estimations: ?latest=true|false &prospectId= &prospectProjectId= &towerId= &status= &searchTerm= &page= &limit=
router.get(
    "/list",
    authenticate(ESTIMATION_ROLES),
    estimationRules.listEstimationsRules,
    validate,
    prospectEstimationController.listEstimations
);

// full view of any version: tower -> floors -> flats -> rooms -> items, item prices, other charges
router.get(
    "/getById/:id",
    authenticate(ESTIMATION_ROLES),
    estimationRules.estimationIdRule,
    validate,
    prospectEstimationController.getEstimationById
);

// only prospect_estimation_items of one estimation (quantities, prices, labour & installation, master list name)
router.get(
    "/:id/items",
    authenticate(ESTIMATION_ROLES),
    estimationRules.estimationIdRule,
    validate,
    prospectEstimationController.getEstimationItems
);

router.get(
    "/tower/:towerId/latest",
    authenticate(ESTIMATION_ROLES),
    estimationRules.estimationTowerIdRule,
    validate,
    prospectEstimationController.getLatestEstimationByTower
);

router.get(
    "/tower/:towerId/versions",
    authenticate(ESTIMATION_ROLES),
    estimationRules.estimationTowerIdRule,
    validate,
    prospectEstimationController.getEstimationVersions
);

// master list quantities tower-wise (from prospect_estimation_items, latest version per tower)
router.get(
    "/project/:prospectProjectId/items",
    authenticate(ESTIMATION_ROLES),
    estimationRules.estimationProjectIdRule,
    validate,
    prospectEstimationController.getProjectItemQuantities
);

/* ---------------- edits ---------------- */

// one update call: { rooms?, floors?, prices?, charges? }
router.put(
    "/edit/:id",
    authenticate(ESTIMATION_ROLES),
    estimationRules.updateEstimationRules,
    validate,
    prospectEstimationController.updateEstimation
);

router.put(
    "/:id/rooms",
    authenticate(ESTIMATION_ROLES),
    estimationRules.saveRoomItemsRules,
    validate,
    prospectEstimationController.saveRoomItems
);

// floor-level items: basement, podium, ground ... floors without rooms
router.put(
    "/:id/floors",
    authenticate(ESTIMATION_ROLES),
    estimationRules.saveFloorItemsRules,
    validate,
    prospectEstimationController.saveFloorItems
);

router.post(
    "/:id/bulkAssign",
    authenticate(ESTIMATION_ROLES),
    estimationRules.bulkAssignRules,
    validate,
    prospectEstimationController.bulkAssign
);

router.put(
    "/:id/prices",
    authenticate(ESTIMATION_ROLES),
    estimationRules.updatePricesRules,
    validate,
    prospectEstimationController.updatePrices
);

/* ---------------- other charges ---------------- */

router.post(
    "/:id/charges",
    authenticate(ESTIMATION_ROLES),
    estimationRules.addChargesRules,
    validate,
    prospectEstimationController.addCharges
);

router.put(
    "/:id/charges/:chargeId",
    authenticate(ESTIMATION_ROLES),
    estimationRules.updateChargeRules,
    validate,
    prospectEstimationController.updateCharge
);

router.delete(
    "/:id/charges/:chargeId",
    authenticate(ESTIMATION_ROLES),
    estimationRules.deleteChargeRules,
    validate,
    prospectEstimationController.deleteCharge
);

/* ---------------- status ---------------- */

router.post(
    "/:id/send",
    authenticate(ESTIMATION_ROLES),
    estimationRules.estimationIdRule,
    validate,
    prospectEstimationController.sendEstimation
);

router.post(
    "/:id/approve",
    authenticate(ESTIMATION_ROLES),
    estimationRules.estimationIdRule,
    validate,
    prospectEstimationController.approveEstimation
);

router.post(
    "/:id/reject",
    authenticate(ESTIMATION_ROLES),
    estimationRules.rejectEstimationRules,
    validate,
    prospectEstimationController.rejectEstimation
);

module.exports = router;
