// Prospect estimation (room / floor-wise master list items, versioned).
// Mounted at /api/prospect/estimation (routes/index.js).
// DRAFT is edited in place. Editing a SENT or REJECTED estimation creates the next version.

const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const { validate } = require("../middlewares/validations");
const prospectEstimationController = require("../controllers/prospectEstimationController");
const estimationRules = require("../middlewares/prospectEstimationValidation");
const checkAccess = require("../middlewares/checkAccess");
const { MODULE_KEYS } = require("../utils/constants");

// open to employees who have Prospects or BOQ & Estimation
const ESTIMATION_SCREENS = [MODULE_KEYS.PROSPECTS, MODULE_KEYS.BOQ_ESTIMATION];

/* ---------------- create ---------------- */

router.post(
    "/add",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.createEstimationRules,
    validate,
    prospectEstimationController.createEstimation
);

/* ---------------- reads ---------------- */

// all estimations: ?latest=true|false &prospectId= &prospectProjectId= &towerId= &status= &searchTerm= &page= &limit=
router.get(
    "/list",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.listEstimationsRules,
    validate,
    prospectEstimationController.listEstimations
);

// full view of any version: tower -> floors -> flats -> rooms -> items, item prices, other charges
router.get(
    "/getById/:id",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.estimationIdRule,
    validate,
    prospectEstimationController.getEstimationById
);

// only prospect_estimation_items of one estimation (quantities, prices, labour & installation, master list name)
router.get(
    "/:id/items",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.estimationIdRule,
    validate,
    prospectEstimationController.getEstimationItems
);

router.get(
    "/tower/:towerId/latest",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.estimationTowerIdRule,
    validate,
    prospectEstimationController.getLatestEstimationByTower
);

router.get(
    "/tower/:towerId/versions",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.estimationTowerIdRule,
    validate,
    prospectEstimationController.getEstimationVersions
);

// master list quantities tower-wise (from prospect_estimation_items, latest version per tower)
router.get(
    "/project/:prospectProjectId/items",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.estimationProjectIdRule,
    validate,
    prospectEstimationController.getProjectItemQuantities
);

/* ---------------- edits ---------------- */

// one update call: { rooms?, floors?, prices?, charges? }
router.put(
    "/edit/:id",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.updateEstimationRules,
    validate,
    prospectEstimationController.updateEstimation
);

router.put(
    "/:id/rooms",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.saveRoomItemsRules,
    validate,
    prospectEstimationController.saveRoomItems
);

// floor-level items: basement, podium, ground ... floors without rooms
router.put(
    "/:id/floors",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.saveFloorItemsRules,
    validate,
    prospectEstimationController.saveFloorItems
);

router.post(
    "/:id/bulkAssign",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.bulkAssignRules,
    validate,
    prospectEstimationController.bulkAssign
);

router.put(
    "/:id/prices",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.updatePricesRules,
    validate,
    prospectEstimationController.updatePrices
);

/* ---------------- other charges ---------------- */

router.post(
    "/:id/charges",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.addChargesRules,
    validate,
    prospectEstimationController.addCharges
);

router.put(
    "/:id/charges/:chargeId",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.updateChargeRules,
    validate,
    prospectEstimationController.updateCharge
);

router.delete(
    "/:id/charges/:chargeId",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.deleteChargeRules,
    validate,
    prospectEstimationController.deleteCharge
);


router.post(
    "/:id/send",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.estimationIdRule,
    validate,
    prospectEstimationController.sendEstimation
);

router.post(
    "/:id/approve",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.estimationIdRule,
    validate,
    prospectEstimationController.approveEstimation
);

router.post(
    "/:id/reject",
    authenticate(), checkAccess(ESTIMATION_SCREENS),
    estimationRules.rejectEstimationRules,
    validate,
    prospectEstimationController.rejectEstimation
);

module.exports = router;
