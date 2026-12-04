const express = require("express");
const router = express.Router();
const authenticate = require("../middlewares/authMiddleware");
const roleController = require("../controllers/roleController");
const { ADMIN } = require("../utils/constants");

router.post(
  "/add",
  authenticate([ADMIN]),
  roleController.addRole
);

// Public: used by the login page before the user is signed in
router.get(
  "/loginRoles",
  roleController.getLoginRoles
);

router.get(
  "/getAllRoles",
  authenticate(),
  roleController.getAllRoles
);

router.get(
  "/getRoleById/:id",
  authenticate(),
  roleController.getRoleById
);

router.put(
  "/editRole/:id",
  authenticate([ADMIN]),
  roleController.updateRole
);

router.delete(
  "/deleteRole/:id",
  authenticate([ADMIN]),
  roleController.deleteRole
);

module.exports = router;