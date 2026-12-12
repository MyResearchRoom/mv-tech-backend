// Old frontend sends units1Rk ... units4Bhk on each floor.
// Turn them into the new `mix` format so the old screen keeps working until it is updated.
const LEGACY_UNIT_FIELDS = {
  units1Rk: "1RK",
  units1Bhk: "1BHK",
  units2Bhk: "2BHK",
  units3Bhk: "3BHK",
  units4Bhk: "4BHK",
};

const convertLegacyUnitCounts = (floor) => {
  if (!floor || typeof floor !== "object" || Array.isArray(floor)) return;

  const legacyKeys = Object.keys(LEGACY_UNIT_FIELDS).filter((key) => floor[key] !== undefined);
  if (!legacyKeys.length) return;

  if (floor.mix === undefined && floor.units === undefined && floor.copyFromFloorLabel === undefined) {
    floor.mix = legacyKeys.map((key) => ({
      unitTypeCode: LEGACY_UNIT_FIELDS[key],
      count: floor[key],
    }));
  }
  legacyKeys.forEach((key) => delete floor[key]);
};

module.exports = (req, res, next) => {
  const project = req.body.project;
  if (project === undefined) return next();

  let parsedProject = project;
  if (typeof project === "string") {
    if (!project.trim()) {
      req.body.project = {};
      return next();
    }

    try {
      parsedProject = JSON.parse(project);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "Project must contain valid JSON.",
      });
    }
  }

  if (!parsedProject || typeof parsedProject !== "object" || Array.isArray(parsedProject)) {
    return res.status(400).json({
      success: false,
      message: "Project must be a JSON object.",
    });
  }

  if (Array.isArray(parsedProject.towers)) {
    parsedProject.towers.forEach((tower) => {
      if (!tower || typeof tower !== "object" || Array.isArray(tower)) return;

      if (Array.isArray(tower.floors)) {
        tower.floorRecords = Array.isArray(tower.floorRecords)
          ? tower.floorRecords
          : tower.floors;
        delete tower.floors;
      }

      if (Array.isArray(tower.floorRecords)) {
        tower.floorRecords.forEach(convertLegacyUnitCounts);
      }
    });
  }

  req.body.project = parsedProject;
  return next();
};
