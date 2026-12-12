const express = require("express");
const router = express.Router();
const authenticate = require("../middlewares/authMiddleware");
const accessController = require("../controllers/accessController");
const { ADMIN } = require("../utils/constants");

// Logged-in user: own screens (sidebar + route guard in the frontend)
router.get(
  "/me",
  authenticate(),
  accessController.getMyAccess
);

// Admin: screen checklist
router.get(
  "/modules",
  authenticate([ADMIN]),
  accessController.getModules
);

// Admin: one employee's screens (checklist with assigned true/false)
router.get(
  "/user/:userId",
  authenticate([ADMIN]),
  accessController.getUserAccess
);

// Admin: save the ticked screens, body { moduleKeys: [...] }
router.put(
  "/user/:userId",
  authenticate([ADMIN]),
  accessController.updateUserAccess
);

module.exports = router;
