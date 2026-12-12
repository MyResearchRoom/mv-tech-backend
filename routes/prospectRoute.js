const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");         
const { uploadDrawings } = require("../middlewares/upload");
const parseProjectPayload = require("../middlewares/parseProjectPayload");
const {
    createProspectRules,
    updateProspectRules,
    prospectIdRule,
    prospectProjectIdRule,
    addProspectProjectTowersRules,
    documentOwnerRules,
    uploadProspectDrawingsRules,
    companyIdQueryRule,
    prospectListRules,
    towerIdRule,
    unitIdRule,
    combineUnitsRules,
    unitTypeListRules,
    unitTypeIdRule,
    createUnitTypeRules,
    updateUnitTypeRules,
} = require("../middlewares/prospectValidation");
const { validate } = require("../middlewares/validations");
const prospectController = require("../controllers/prospectController");
const activityLogController = require("../controllers/activityLogController");
const checkAccess = require("../middlewares/checkAccess");
const { MODULE_KEYS } = require("../utils/constants");

router.post(
    "/add",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    uploadDrawings,
    parseProjectPayload,
    createProspectRules,
    validate,
    prospectController.createProspect
);

// read-only prospect lookups: also used by the BOQ & Estimation and Design & Drawings screens
const PROSPECT_READ_SCREENS = [
    MODULE_KEYS.PROSPECTS,
    MODULE_KEYS.BOQ_ESTIMATION,
    MODULE_KEYS.DESIGN_DRAWINGS,
];

const DRAWING_SCREENS = [MODULE_KEYS.PROSPECTS, MODULE_KEYS.DESIGN_DRAWINGS];

router.get(
    "/getAllProspect",
    authenticate(), checkAccess(PROSPECT_READ_SCREENS),
    companyIdQueryRule,
    prospectListRules,
    validate,
    prospectController.getAllProspects
);

router.get(
    "/getProspectById/:id",
    authenticate(), checkAccess(PROSPECT_READ_SCREENS),
    prospectIdRule, 
    validate, 
    prospectController.getProspectById
);

// Activity Timeline tab: ?page= &limit=  (newest first)
router.get(
    "/:id/activity",
    authenticate(), checkAccess(PROSPECT_READ_SCREENS),
    prospectIdRule,
    validate,
    activityLogController.getProspectActivity
);

router.get(
    "/documents/:id",
    authenticate(), checkAccess(DRAWING_SCREENS),
    prospectController.getDocumentById
);

router.get(
    "/documents",
    authenticate(), checkAccess(DRAWING_SCREENS),
    documentOwnerRules,
    validate,
    prospectController.getDocumentsByOwner
);

router.post(
    "/:id/drawings",
    authenticate(), checkAccess(DRAWING_SCREENS),
    uploadDrawings,
    uploadProspectDrawingsRules,
    validate,
    prospectController.uploadProspectDrawings
);

router.delete(
    "/documents/:id",
    authenticate(), checkAccess(DRAWING_SCREENS),
    prospectController.deleteDocumentById
);

router.put(
    "/edit/:id", 
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    uploadDrawings, 
    parseProjectPayload,
    updateProspectRules, 
    validate, 
    prospectController.updateProspect
);


router.delete(
    "/deleteProspect/:id", 
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    prospectIdRule, 
    validate, 
    prospectController.deleteProspect
);

// Converting a prospect to clients / projects: routes/clientRoute.js (/api/client/convert/...)

router.post(
    "/towers/:projectId",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    prospectProjectIdRule,
    parseProjectPayload,
    addProspectProjectTowersRules,
    validate,
    prospectController.addProspectProjectTowers
);

// ---------- tower floors and units ----------

router.get(
    "/towers/getTowerById/:towerId",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    towerIdRule,
    validate,
    prospectController.getTowerUnits
);

router.post(
    "/units/combine",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    combineUnitsRules,
    validate,
    prospectController.combineUnits
);

router.post(
    "/units/:unitId/split",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    unitIdRule,
    validate,
    prospectController.splitUnit
);

// ---------- unit types (1RK, 2.5BHK, Duplex, Jodi, Shop ...) ----------

router.get(
    "/unitTypes/getAll",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    unitTypeListRules,
    validate,
    prospectController.getUnitTypes
);

router.get(
    "/unitTypes/getById/:id",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    unitTypeIdRule,
    validate,
    prospectController.getUnitTypeById
);

router.post(
    "/unitTypes/add",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    createUnitTypeRules,
    validate,
    prospectController.addUnitType
);

router.put(
    "/unitTypes/edit/:id",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    updateUnitTypeRules,
    validate,
    prospectController.updateUnitType
);

router.delete(
    "/unitTypes/delete/:id",
    authenticate(), checkAccess(MODULE_KEYS.PROSPECTS),
    unitTypeIdRule,
    validate,
    prospectController.deleteUnitType
);

module.exports = router;


