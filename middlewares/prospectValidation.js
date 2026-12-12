const { body, param, query } = require("express-validator");
const { Prospect, Company, UnitType, ProspectTowerFloor } = require("../models");
const { Op } = require("sequelize");

const STRUCTURAL_FLOOR_TYPES = ["BASEMENT", "GROUND", "PODIUM"];
const FLOOR = "project.towers.*.floorRecords.*";
const UNIT = `${FLOOR}.units.*`;
const nullable = { values: "null" };

const isPlainObject = (value) => value && typeof value === "object" && !Array.isArray(value);

const checkFloorShape = (floor) => {
  if (!isPlainObject(floor)) throw new Error("Each floor must be an object.");

  const hasUnits = floor.units !== undefined;
  const hasMix = floor.mix !== undefined;
  if (hasUnits && hasMix) {
    throw new Error("Send either units (flat-wise) or mix (counts) for a floor, not both.");
  }

  if (floor.copyFromFloorLabel !== undefined) {
    if (floor.id !== undefined) throw new Error("copyFromFloorLabel can only be used for new floors.");
    if (hasUnits || hasMix) {
      throw new Error("A copied floor takes its units from the source floor. Don't send units or mix with it.");
    }
  } else if (floor.repeat !== undefined) {
    throw new Error("repeat can only be used together with copyFromFloorLabel.");
  }

  if (floor.id === undefined && STRUCTURAL_FLOOR_TYPES.includes(floor.floorType) &&
    !String(floor.floorLabel || "").trim()) {
    throw new Error("floorLabel (for example G, B1, P1) is required to add units to a basement, ground or podium floor.");
  }

  for (const unit of Array.isArray(floor.units) ? floor.units : []) {
    if (!isPlainObject(unit)) throw new Error("Each unit must be an object.");
    if (unit.id === undefined && unit.unitTypeId === undefined && !unit.unitTypeCode) {
      throw new Error("Each new unit needs unitTypeId or unitTypeCode.");
    }
    for (const level of Array.isArray(unit.levels) ? unit.levels : []) {
      if (!isPlainObject(level) || (level.floorId === undefined && !level.floorLabel)) {
        throw new Error("Each unit level needs floorId or floorLabel.");
      }
    }
    for (const room of Array.isArray(unit.rooms) ? unit.rooms : []) {
      if (!isPlainObject(room)) throw new Error("Each room must be an object.");
      if (room.id === undefined && room.roomTypeId === undefined) {
        throw new Error("Each new room needs roomTypeId.");
      }
    }
  }

  for (const item of Array.isArray(floor.mix) ? floor.mix : []) {
    if (!isPlainObject(item) || (item.unitTypeId === undefined && !item.unitTypeCode)) {
      throw new Error("Each mix row needs unitTypeId or unitTypeCode.");
    }
    if (item.unitNos !== undefined) {
      if (!Array.isArray(item.unitNos)) throw new Error("unitNos must be an array of flat numbers.");
      if (item.unitNos.length > Number(item.count || 0)) {
        throw new Error(`${item.unitNos.length} flat numbers were sent for ${item.count || 0} flat(s) of one unit type.`);
      }
    }
  }

  // the same flat number can't be used twice on one floor
  const sentNos = [
    ...(Array.isArray(floor.units) ? floor.units.map((unit) => unit?.unitNo) : []),
    ...(Array.isArray(floor.mix) ? floor.mix.flatMap((item) => (Array.isArray(item?.unitNos) ? item.unitNos : [])) : []),
  ]
    .filter((no) => typeof no === "string" && no.trim())
    .map((no) => no.trim().toUpperCase());
  const duplicate = sentNos.find((no, i) => sentNos.indexOf(no) !== i);
  if (duplicate) throw new Error(`Flat number ${duplicate} is used more than once on this floor.`);

  return true;
};

// Lower floors between Ground and the upper floors, bottom to top:
//   lowerFloors: [{ floorTypeId: <LOWER_FLOOR_TYPE id>, count }]
// [] removes them all. Left out = the saved lower floors are kept (or `podiums` is used).
const MAX_LOWER_FLOORS = 50;
const lowerFloorRules = () => [
  body("project.towers.*.lowerFloors")
    .optional()
    .isArray().withMessage("Tower lowerFloors must be an array.")
    .bail()
    .custom((rows) => {
      const typeIds = [];
      let total = 0;
      for (const row of rows) {
        if (!isPlainObject(row)) throw new Error("Each lower floor row must be an object.");
        typeIds.push(Number(row.floorTypeId));
        total += Number(row.count) || 0;
      }
      if (new Set(typeIds).size !== typeIds.length) {
        throw new Error("A lower floor type can be added only once per tower. Use its count instead.");
      }
      if (total > MAX_LOWER_FLOORS) throw new Error(`A tower can have at most ${MAX_LOWER_FLOORS} lower floors.`);
      return true;
    }),
  body("project.towers.*.lowerFloors.*.floorTypeId")
    .isInt({ min: 1 }).withMessage("Lower floor type ID must be a positive integer.")
    .toInt(),
  body("project.towers.*.lowerFloors.*.count")
    .isInt({ min: 0, max: MAX_LOWER_FLOORS }).withMessage(`Lower floor count must be a whole number from 0 to ${MAX_LOWER_FLOORS}.`)
    .toInt(),
];

const floorRecordRules = () => [
  ...lowerFloorRules(),
  body("project.towers.*.floorRecords")
    .optional()
    .isArray()
    .withMessage("Tower floorRecords must be an array."),
  body(FLOOR).custom(checkFloorShape),

  body(`${FLOOR}.id`)
    .optional()
    .isInt({ min: 1 }).withMessage("Invalid floor ID.")
    .toInt(),
  // FLOOR_TYPE master value. The service checks it exists and fills floorType from it.
  body(`${FLOOR}.floorTypeId`)
    .optional()
    .isInt({ min: 1 }).withMessage("Floor type ID must be a positive integer.")
    .toInt(),
  // Older requests may still send the name (e.g. "TYPICAL"); it is looked up in FLOOR_TYPE.
  body(`${FLOOR}.floorType`)
    .optional()
    .trim()
    .notEmpty().withMessage("Floor type cannot be empty.")
    .bail()
    .isLength({ max: 150 }).withMessage("Floor type must be 150 characters or fewer."),
  body(`${FLOOR}.floorLabel`)
    .optional()
    .trim()
    .notEmpty().withMessage("Floor label cannot be empty.")
    .bail()
    .isLength({ max: 20 }).withMessage("Floor label must be 20 characters or fewer."),
  body(`${FLOOR}.entryMode`)
    .optional()
    .isIn(ProspectTowerFloor.ENTRY_MODES)
    .withMessage("Entry mode must be QUICK or DETAILED."),
  body(`${FLOOR}.remarks`)
    .optional(nullable).trim().isLength({ max: 255 })
    .withMessage("Floor remarks must be 255 characters or fewer."),
  body(`${FLOOR}.copyFromFloorLabel`)
    .optional()
    .trim()
    .notEmpty().withMessage("copyFromFloorLabel cannot be empty.")
    .bail()
    .isLength({ max: 20 }),
  body(`${FLOOR}.repeat`)
    .optional()
    .isInt({ min: 1, max: 200 }).withMessage("repeat must be between 1 and 200.")
    .toInt(),

  // QUICK mode
  body(`${FLOOR}.mix`)
    .optional()
    .isArray().withMessage("mix must be an array."),
  body(`${FLOOR}.mix.*.unitTypeId`)
    .optional()
    .isInt({ min: 1 }).withMessage("Invalid unit type ID.")
    .toInt(),
  body(`${FLOOR}.mix.*.unitTypeCode`)
    .optional().trim().isLength({ max: 30 }),
  body(`${FLOOR}.mix.*.count`)
    .isInt({ min: 0, max: 500 }).withMessage("Unit count must be a whole number from 0 to 500.")
    .toInt(),
  // optional flat numbers for this row, in order; blank / missing ones are numbered automatically
  body(`${FLOOR}.mix.*.unitNos.*`)
    .optional({ values: "null" })
    .isString().withMessage("Flat number must be text.")
    .bail()
    .trim()
    .isLength({ max: 20 }).withMessage("Flat number must be 20 characters or fewer."),

  // DETAILED mode
  body(`${FLOOR}.units`)
    .optional()
    .isArray().withMessage("units must be an array."),
  body(`${UNIT}.id`)
    .optional()
    .isInt({ min: 1 }).withMessage("Invalid unit ID.")
    .toInt(),
  body(`${UNIT}.unitNo`)
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 20 }).withMessage("Unit number must be 20 characters or fewer."),
  body(`${UNIT}.unitTypeId`)
    .optional()
    .isInt({ min: 1 }).withMessage("Invalid unit type ID.")
    .toInt(),
  body(`${UNIT}.unitTypeCode`)
    .optional().trim().isLength({ max: 30 }),
  body(`${UNIT}.positionNo`)
    .optional()
    .isInt({ min: 1, max: 999 }).withMessage("Position must be a whole number from 1 to 999.")
    .toInt(),
  body(`${UNIT}.positionSpan`)
    .optional()
    .isInt({ min: 1, max: 20 }).withMessage("Position span must be a whole number from 1 to 20.")
    .toInt(),
  body(`${UNIT}.status`)
    .optional()
    .isIn(["PLANNED", "ACTIVE", "CANCELLED"])
    .withMessage("Unit status must be PLANNED, ACTIVE or CANCELLED. Use the combine API to merge units."),
  body(`${UNIT}.meta`)
    .optional(nullable)
    .custom((value) => isPlainObject(value))
    .withMessage("Unit meta must be an object."),
  body(`${UNIT}.levels`)
    .optional()
    .isArray().withMessage("Unit levels must be an array."),
  body(`${UNIT}.levels.*.floorId`)
    .optional()
    .isInt({ min: 1 }).withMessage("Invalid level floor ID.")
    .toInt(),
  body(`${UNIT}.levels.*.floorLabel`)
    .optional().trim().isLength({ max: 20 }),
  body(`${UNIT}.levels.*.levelNo`)
    .optional()
    .isInt({ min: 1, max: 10 }).withMessage("Level number must be from 1 to 10.")
    .toInt(),
  body(`${UNIT}.levels.*.carpetArea`)
    .optional(nullable)
    .isFloat({ min: 0, max: 99999999.99 }).withMessage("Level carpet area must be a non-negative number.")
    .toFloat(),

  // rooms of a flat. Not sent: new flats get their unit type's default rooms.
  body(`${UNIT}.rooms`)
    .optional()
    .isArray({ max: 50 }).withMessage("Unit rooms must be an array of at most 50 rooms."),
  body(`${UNIT}.rooms.*.id`)
    .optional()
    .isInt({ min: 1 }).withMessage("Invalid room ID.")
    .toInt(),
  body(`${UNIT}.rooms.*.roomTypeId`)
    .optional()
    .isInt({ min: 1 }).withMessage("Invalid room type ID.")
    .toInt(),
  body(`${UNIT}.rooms.*.name`)
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 100 }).withMessage("Room name must be 100 characters or fewer."),
  body(`${UNIT}.rooms.*.levelNo`)
    .optional()
    .isInt({ min: 1, max: 10 }).withMessage("Room level must be from 1 to 10.")
    .toInt(),
];

const PROSPECT_TYPES = ["Individual", "Company", "Builder / Developer", "Contractor", "Consultant", "Other"];
const PROJECT_TYPES = ["Residential", "Commercial", "Industrial", "Hospital", "Educational", "Hotel", "Warehouse", "Mixed Use", "Other"];
const PROJECT_STATUSES = ["Concept / Planning", "Under Construction", "Retrofit / Operational"];

// Used by the legal entity (project) GSTIN / PAN. Prospect-level GSTIN / PAN stay disabled.
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const PHONE_REGEX = /^\+?[0-9][0-9\s-]{8,14}$/;

const optional = { checkFalsy: true };

// <field>Id that points to master_dropdown_values. "" or null clears it.
const masterIdRule = (path) =>
  body(path)
    .optional()
    .custom((value) => value === null || value === "" || /^[1-9]\d*$/.test(String(value)))
    .withMessage(`${path} must be a positive integer.`);

// Required <field>Id. The text column is filled from the master name.
const requiredMasterIdRule = (path, label, condition) =>
  (condition ? body(path).if(condition) : body(path))
    .exists({ values: "falsy" }).withMessage(`${label} is required.`).bail()
    .matches(/^[1-9]\d*$/).withMessage(`${label} must be a positive integer.`)
    .toInt();

const hasProject = (value, { req }) =>
  req.body.project && Object.keys(req.body.project).length > 0;

const prospectDetailsRules = [
  body("companyId")
    .notEmpty().withMessage("Company ID is required").bail()
    .isInt({ min: 1 }).withMessage("Invalid company ID").bail()
    .toInt()
    .custom(async (companyId) => {
      const company = await Company.findByPk(companyId, { attributes: ["id"] });
      if (!company) throw new Error("Company not found");
      return true;
    }),

  // prospectType text is filled from this master ID
  requiredMasterIdRule("prospectTypeId", "Prospect type ID"),

  body("companyName")
    .trim().notEmpty().withMessage("Prospect / company name is required").bail()
    .isLength({ max: 150 }).withMessage("Name must be 150 characters or fewer"),

  body("contactPerson")
    .trim().notEmpty().withMessage("Contact person name is required").bail()
    .isLength({ max: 100 }).withMessage("Contact person must be 100 characters or fewer"),

  body("designation").optional(optional).trim().isLength({ max: 100 }),

  body("mobile")
    .trim().notEmpty().withMessage("Mobile number is required").bail()
    .matches(PHONE_REGEX).withMessage("Enter a valid mobile number"),

  body("alternateContact")
    .optional(optional).trim()
    .matches(PHONE_REGEX).withMessage("Enter a valid alternate contact number"),

  body("email")
    .trim().notEmpty().withMessage("Email address is required").bail()
    .isEmail().withMessage("Enter a valid email address").bail()
    .toLowerCase(),

  body("website")
    .optional(optional).trim()
    .isURL({ require_protocol: false }).withMessage("Enter a valid website"),

  // GSTIN / PAN disabled for prospects (commented out, not removed)
  // body("gstin")
  //   .optional(optional).trim().toUpperCase()
  //   .matches(GSTIN_REGEX).withMessage("Enter a valid 15-character GSTIN").bail()
  //   .custom(async (value, { req }) => {
  //     const where = { gstin: value };
  //     if (req.params?.id) where.id = { [Op.ne]: Number(req.params.id) };
  //     const exists = await Prospect.findOne({ where, attributes: ["id"] });
  //     if (exists) throw new Error("A prospect with this GSTIN already exists");
  //     return true;
  //   }),

  // body("pan")
  //   .optional(optional).trim().toUpperCase()
  //   .matches(PAN_REGEX).withMessage("Enter a valid 10-character PAN"),


  body("registeredAddress").optional(optional).trim(),
  body("city").optional(optional).trim().isLength({ max: 80 }),
  body("state").optional(optional).trim().isLength({ max: 80 }),
  body("pinCode")
    .optional(optional).trim()
    .matches(/^[0-9]{6}$/).withMessage("PIN code must be 6 digits"),
  body("country").optional(optional).trim().isLength({ max: 60 }),
  body("remarks").optional(optional).trim(),

  body("builderProjectName").trim().notEmpty().withMessage("Master project name is required").bail(),

  // builderProjectType text is filled from this master ID
  requiredMasterIdRule("builderProjectTypeId", "Master project type ID"),
];

const prospectProjectRules = [
  body("project.projectName")
    .if((value, { req }) => req.body.project && Object.keys(req.body.project).length > 0)
    .trim()
    .notEmpty().withMessage("Project name is required")
    .bail()
    .isLength({ max: 200 }).withMessage("Project name must be 200 characters or fewer"),

  // projectType text is filled from this master ID (required when project is sent)
  requiredMasterIdRule("project.projectTypeId", "Project type ID", hasProject),

  masterIdRule("project.projectStatusId"),
  body("project.projectStatus").optional(optional).trim(),

  // Legal entity (project) GSTIN / PAN
  body("project.gstin")
    .if((value, { req }) => req.body.project && Object.keys(req.body.project).length > 0)
    .trim()
    .notEmpty().withMessage("Project GSTIN is required")
    .bail()
    .toUpperCase()
    .matches(GSTIN_REGEX).withMessage("Enter a valid 15-character project GSTIN"),

  body("project.pan")
    .optional(optional).trim().toUpperCase()
    .matches(PAN_REGEX).withMessage("Enter a valid 10-character project PAN"),
  body("project.projectLocation").optional(optional).trim().isLength({ max: 200 }),
  body("project.city").optional(optional).trim().isLength({ max: 80 }),
  body("project.state").optional(optional).trim().isLength({ max: 80 }),
  body("project.pincode").optional(optional).trim().isLength({ max: 10 }),

  body("project.contactPerson")
    .if((value, { req }) => req.body.project && Object.keys(req.body.project).length > 0)
    .trim()
    .notEmpty().withMessage("Project contact person is required")
    .bail()
    .isLength({ max: 100 }).withMessage("Project contact person must be 100 characters or fewer"),

  // Legal entity contact details (optional)
  body("project.email")
    .optional(optional).trim()
    .isEmail().withMessage("Enter a valid project email address").bail()
    .isLength({ max: 150 }).withMessage("Project email must be 150 characters or fewer")
    .toLowerCase(),
  body("project.mobile")
    .optional(optional).trim()
    .matches(PHONE_REGEX).withMessage("Enter a valid project mobile number"),
  body("project.website")
    .optional(optional).trim()
    .isURL({ require_protocol: false }).withMessage("Enter a valid project website").bail()
    .isLength({ max: 200 }).withMessage("Project website must be 200 characters or fewer"),

  body("project.status").optional().isIn(["ACTIVE", "INACTIVE"]),
  body("project.projectDescription").optional(optional).trim(),
  body("project.expectedTimeline").optional(optional).trim().isLength({ max: 100 }),
  body("project.fireAuthority").optional(optional).trim().isLength({ max: 150 }),
  body("project.fireRequirements").optional(optional).trim(),
];

const prospectTowerRules = [
  body("project.towers")
    .optional()
    .isArray({ min: 1 })
    .withMessage("Towers must be a non-empty array."),
  body("project.towers.*.towerName")
    .if((value, { req }) =>
      Array.isArray(req.body.project?.towers) &&
      req.body.project.towers.length > 0
    )
    .trim()
    .notEmpty().withMessage("Tower name is required.")
    .bail()
    .isLength({ max: 100 })
    .withMessage("Tower name must be 100 characters or fewer."),

  body("project.towers.*.occupancy")
    .optional(optional).trim().isLength({ max: 30 }),
  body("project.towers.*.status")
    .optional(optional).trim().isLength({ max: 50 }),
  masterIdRule("project.towers.*.occupancyId"),
  masterIdRule("project.towers.*.statusId"),
  body("project.towers.*.heightM")
    .optional(optional)
    .isFloat({ min: 0, max: 999999.99 })
    .withMessage("Tower height must be a non-negative number.")
    .toFloat(),
  body("project.towers.*.floors")
    .optional()
    .isInt({ min: 0 }).withMessage("Tower floors must be a non-negative whole number.")
    .toInt(),
  body("project.towers.*.basements")
    .optional()
    .isInt({ min: 0 }).withMessage("Tower basements must be a non-negative whole number.")
    .toInt(),
  body("project.towers.*.podiums")
    .optional()
    .isInt({ min: 0 }).withMessage("Tower podiums must be a non-negative whole number.")
    .toInt(),
  body("project.towers.*.builtUpArea")
    .optional(optional)
    .isFloat({ min: 0, max: 9999999999.99 })
    .withMessage("Tower built-up area must be a non-negative number.")
    .toFloat(),
  ...floorRecordRules(),
];

exports.addProspectProjectTowersRules = [
  body("project.towers")
    .isArray({ min: 1 })
    .withMessage("Towers must be a non-empty array.")
    .bail()
    .custom((towers) => towers.every((tower) =>
      tower &&
      typeof tower === "object" &&
      !Array.isArray(tower) &&
      tower.id === undefined &&
      (!Array.isArray(tower.floorRecords) ||
        tower.floorRecords.every((floor) =>
          floor &&
          floor.id === undefined &&
          (!Array.isArray(floor.units) || floor.units.every((unit) => unit && unit.id === undefined))))
    ))
    .withMessage("Only new towers, floors and units can be added."),
  ...prospectTowerRules.slice(1),
];

exports.createProspectRules = [
  // Existing prospect (same builder) whose details were copied; only on create.
  // The service checks it and stores its original.
  body("copiedFromProspectId")
    .optional({ values: "falsy" })
    .isInt({ min: 1 }).withMessage("Invalid copied-from prospect.")
    .toInt(),
  ...prospectDetailsRules,
  ...prospectProjectRules,
  ...prospectTowerRules,
];

const prospectTowerUpdateRules = [
  body("project.towers")
    .optional()
    .isArray()
    .withMessage("Towers must be an array.")
    .bail()
    .custom((towers) => towers.every((tower) => {
        if (!tower || typeof tower !== "object" || Array.isArray(tower)) return false;
        if (!tower.id && !String(tower.towerName || "").trim()) return false;
        const floorRecords = Array.isArray(tower.floorRecords) ? tower.floorRecords : [];
        return floorRecords.every((floor) => floor && typeof floor === "object" && !Array.isArray(floor));
      }))
      .withMessage("New towers require a name."),
  body("project.towers.*.id")
    .optional()
    .isInt({ min: 1 }).withMessage("Invalid tower ID.")
    .toInt(),
  body("project.towers.*.towerName")
    .optional()
    .trim()
    .notEmpty().withMessage("Tower name cannot be empty.")
    .bail()
    .isLength({ max: 100 }).withMessage("Tower name must be 100 characters or fewer."),
  body("project.towers.*.occupancy")
    .optional(optional).trim().isLength({ max: 30 }),
  body("project.towers.*.status")
    .optional(optional).trim().isLength({ max: 50 }),
  masterIdRule("project.towers.*.occupancyId"),
  masterIdRule("project.towers.*.statusId"),
  body("project.towers.*.heightM")
    .optional()
    .isFloat({ min: 0, max: 999999.99 })
    .withMessage("Tower height must be a non-negative number.")
    .toFloat(),
  body("project.towers.*.floors")
    .optional()
    .isInt({ min: 0 }).withMessage("Tower floors must be a non-negative whole number.")
    .toInt(),
  body("project.towers.*.basements")
    .optional()
    .isInt({ min: 0 }).withMessage("Tower basements must be a non-negative whole number.")
    .toInt(),
  body("project.towers.*.podiums")
    .optional()
    .isInt({ min: 0 }).withMessage("Tower podiums must be a non-negative whole number.")
    .toInt(),
  body("project.towers.*.builtUpArea")
    .optional()
    .isFloat({ min: 0, max: 9999999999.99 })
    .withMessage("Tower built-up area must be a non-negative number.")
    .toFloat(),
  ...floorRecordRules(),
];

exports.prospectIdRule = [
  param("id").isInt({ min: 1 }).withMessage("Invalid prospect id").toInt(),
];

exports.prospectProjectIdRule = [
  param("projectId").isInt({ min: 1 }).withMessage("Invalid prospect project id").toInt(),
];

exports.documentOwnerRules = [
  query("ownerId").isInt({ min: 1 }).withMessage("Invalid owner id").toInt(),
  query("ownerType")
    .isIn(["prospect", "client", "project"])
    .withMessage("Owner type must be prospect, client, or project"),
  query("towerId")
    .optional({ values: "falsy" })
    .isInt({ min: 1 }).withMessage("Invalid tower id")
    .toInt(),
];

exports.uploadProspectDrawingsRules = [
  ...exports.prospectIdRule,
  body("towerId")
    .optional({ values: "falsy" })
    .isInt({ min: 1 }).withMessage("Invalid tower id")
    .toInt(),
];

exports.prospectListRules = [
  query("prospectTypeId")
    .optional(optional)
    .isInt({ min: 1 }).withMessage("prospectTypeId must be a positive integer.")
    .toInt(),
  // true: only original prospects (copiedFromProspectId IS NULL), one per builder
  query("originalsOnly")
    .optional({ values: "falsy" })
    .isIn(["true", "false"]).withMessage("originalsOnly must be true or false."),
];

exports.companyIdQueryRule = [
  query("companyId")
    .notEmpty().withMessage("Company ID is required").bail()
    .isInt({ min: 1 }).withMessage("Invalid company ID").bail()
    .toInt()
    .custom(async (companyId) => {
      const company = await Company.findByPk(companyId, { attributes: ["id"] });
      if (!company) throw new Error("Company not found");
      return true;
    }),
];

/* ---------------- tower units / unit types ---------------- */

exports.towerIdRule = [
  param("towerId").isInt({ min: 1 }).withMessage("Invalid tower id").toInt(),
];

exports.unitIdRule = [
  param("unitId").isInt({ min: 1 }).withMessage("Invalid unit id").toInt(),
];

exports.combineUnitsRules = [
  body("unitIds")
    .isArray({ min: 2 }).withMessage("Select at least 2 units to combine.")
    .bail()
    .custom((value, { req }) => {
      if (req.body.unitTypeId === undefined && !req.body.unitTypeCode) {
        throw new Error("unitTypeId or unitTypeCode of the Jodi type is required.");
      }
      return true;
    }),
  body("unitIds.*").isInt({ min: 1 }).withMessage("Invalid unit id.").toInt(),
  body("unitTypeId").optional().isInt({ min: 1 }).withMessage("Invalid unit type id.").toInt(),
  body("unitTypeCode").optional().trim().isLength({ max: 30 }),
  body("unitNo").optional({ values: "falsy" }).trim().isLength({ max: 20 })
    .withMessage("Unit number must be 20 characters or fewer."),
  body("mode").optional().isIn(["KEEP", "REPLACE"]).withMessage("Mode must be KEEP or REPLACE."),
];

const UNIT_TYPE_CODE_REGEX = /^[A-Za-z0-9._+-]+$/;

const unitTypeFieldRules = (required) => {
  const maybe = (chain) => (required ? chain : chain.optional());
  return [
    maybe(body("code"))
      .trim()
      .notEmpty().withMessage("Unit type code is required.").bail()
      .isLength({ max: 30 }).withMessage("Code must be 30 characters or fewer.").bail()
      .matches(UNIT_TYPE_CODE_REGEX).withMessage("Code can use letters, numbers, dot, dash, plus and underscore only."),
    maybe(body("name"))
      .trim()
      .notEmpty().withMessage("Unit type name is required.").bail()
      .isLength({ max: 100 }).withMessage("Name must be 100 characters or fewer."),
    body("category").optional().isIn(UnitType.CATEGORIES)
      .withMessage(`Category must be one of ${UnitType.CATEGORIES.join(", ")}.`),
    body("layoutKind").optional().isIn(UnitType.LAYOUT_KINDS)
      .withMessage(`Layout must be one of ${UnitType.LAYOUT_KINDS.join(", ")}.`),
    body("levels").optional().isInt({ min: 1, max: 10 }).withMessage("Levels must be from 1 to 10.").toInt(),
    body("combinesCount").optional().isInt({ min: 1, max: 10 }).withMessage("Combines count must be from 1 to 10.").toInt(),

    // default room layout: [{ roomTypeId, roomCount, levelNo }]. [] removes all rooms.
    body("rooms").optional().isArray({ max: 30 }).withMessage("rooms must be an array of at most 30 rows."),
    body("rooms.*").custom((room) => isPlainObject(room)).withMessage("Each room row must be an object."),
    body("rooms.*.roomTypeId")
      .exists({ values: "falsy" }).withMessage("Each room row needs roomTypeId.").bail()
      .isInt({ min: 1 }).withMessage("Invalid room type ID.")
      .toInt(),
    body("rooms.*.roomCount")
      .exists({ values: "falsy" }).withMessage("Each room row needs roomCount.").bail()
      .isInt({ min: 1, max: 20 }).withMessage("roomCount must be from 1 to 20.")
      .toInt(),
    body("rooms.*.levelNo")
      .optional()
      .isInt({ min: 1, max: 10 }).withMessage("Room level must be from 1 to 10.")
      .toInt(),
  ];
};

exports.unitTypeListRules = [
  query("prospectProjectId").optional().isInt({ min: 1 }).withMessage("Invalid prospect project id").toInt(),
];

exports.unitTypeIdRule = [
  param("id").isInt({ min: 1 }).withMessage("Invalid unit type id").toInt(),
];

exports.createUnitTypeRules = [
  body("prospectProjectId").optional(nullable).isInt({ min: 1 }).withMessage("Invalid prospect project id").toInt(),
  ...unitTypeFieldRules(true),
];

exports.updateUnitTypeRules = [
  ...exports.unitTypeIdRule,
  ...unitTypeFieldRules(false),
];

exports.updateProspectRules = [
  ...exports.prospectIdRule,
  ...prospectDetailsRules,
  ...prospectProjectRules,
  ...prospectTowerUpdateRules,
];