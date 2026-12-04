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
const { ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER } = require("../utils/constants");

router.post(
    "/add",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    uploadDrawings,
    parseProjectPayload,
    createProspectRules,
    validate,
    prospectController.createProspect
);

router.get(
    "/getAllProspect", 
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    companyIdQueryRule,
    prospectListRules,
    validate,
    prospectController.getAllProspects
);

router.get(
    "/getProspectById/:id", 
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    prospectIdRule, 
    validate, 
    prospectController.getProspectById
);

router.get(
    "/documents/:id", 
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    prospectController.getDocumentById
);

router.get(
    "/documents",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    documentOwnerRules,
    validate,
    prospectController.getDocumentsByOwner
);

router.post(
    "/:id/drawings",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    prospectIdRule,
    validate,
    uploadDrawings,
    prospectController.uploadProspectDrawings
);

router.delete(
    "/documents/:id",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    prospectController.deleteDocumentById
);

router.put(
    "/edit/:id", 
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    uploadDrawings, 
    parseProjectPayload,
    updateProspectRules, 
    validate, 
    prospectController.updateProspect
);


router.delete(
    "/deleteProspect/:id", 
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    prospectIdRule, 
    validate, 
    prospectController.deleteProspect
);

router.post(
    "/towers/:projectId",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    prospectProjectIdRule,
    parseProjectPayload,
    addProspectProjectTowersRules,
    validate,
    prospectController.addProspectProjectTowers
);

// ---------- tower floors and units ----------

router.get(
    "/towers/getTowerById/:towerId",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    towerIdRule,
    validate,
    prospectController.getTowerUnits
);

router.post(
    "/units/combine",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    combineUnitsRules,
    validate,
    prospectController.combineUnits
);

router.post(
    "/units/:unitId/split",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    unitIdRule,
    validate,
    prospectController.splitUnit
);

// ---------- unit types (1RK, 2.5BHK, Duplex, Jodi, Shop ...) ----------

router.get(
    "/unitTypes/getAll",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    unitTypeListRules,
    validate,
    prospectController.getUnitTypes
);

router.get(
    "/unitTypes/getById/:id",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    unitTypeIdRule,
    validate,
    prospectController.getUnitTypeById
);

router.post(
    "/unitTypes/add",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    createUnitTypeRules,
    validate,
    prospectController.addUnitType
);

router.put(
    "/unitTypes/edit/:id",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    updateUnitTypeRules,
    validate,
    prospectController.updateUnitType
);

router.delete(
    "/unitTypes/delete/:id",
    authenticate([ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER]),
    unitTypeIdRule,
    validate,
    prospectController.deleteUnitType
);

module.exports = router;


