const router = require("express").Router();
const authenticate = require("../middlewares/authMiddleware");
const { validate } = require("../middlewares/validations");

const {
  createMasterDropdownRules,
  updateMasterDropdownRules,
  masterDropdownIdRule,
  masterDropdownListRules,
} = require("../middlewares/masterDropdownValidation");

const masterDropdownController = require("../controllers/masterDropdownController");

const { ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER } = require("../utils/constants");

const ALL_ROLES = [ADMIN,DESIGN_HEAD,INVENTORY_MANAGER,PROJECT_MANAGER,ACCOUNT_MANAGER,CLIENT_MANAGER];

router.get(
  "/getTypeCodes",
  authenticate(ALL_ROLES),
  masterDropdownController.getMasterTypeCodes
);

router.post(
  "/add",
  authenticate(ALL_ROLES),
  createMasterDropdownRules,
  validate,
  masterDropdownController.addMasterDropdownValue
);

router.get(
  "/getAll",
  authenticate(ALL_ROLES),
  masterDropdownListRules,
  validate,
  masterDropdownController.getAllMasterDropdownValues
);

router.get(
  "/getById/:id",
  authenticate(ALL_ROLES),
  masterDropdownIdRule,
  validate,
  masterDropdownController.getMasterDropdownValueById
);

router.put(
  "/edit/:id",
  authenticate(ALL_ROLES),
  updateMasterDropdownRules,
  validate,
  masterDropdownController.updateMasterDropdownValue
);

router.delete(
  "/delete/:id",
  authenticate(ALL_ROLES),
  masterDropdownIdRule,
  validate,
  masterDropdownController.deleteMasterDropdownValue
);

module.exports = router;
