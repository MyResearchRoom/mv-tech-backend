const { Op } = require("sequelize");
const {
  sequelize, Prospect, ProspectProject, ProspectTower, ProspectTowerFloor,
  UnitType, ProspectUnit, ProspectUnitLevel,
  UnitTypeRoom, ProspectUnitRoom, MasterDropdownValue, Project,
} = require("../models");
const { MASTER_TYPE_CODES } = require("../utils/constants");
const {
  COMMON_AREA_ROOM_TYPE,
  isCommonAreaType,
  commonUnitNoPrefix,
} = require("../utils/commonArea");

const httpError = (status, message) => Object.assign(new Error(message), { status });

const pickFields = (source, fields) =>
  fields.reduce((result, field) => {
    if (Object.prototype.hasOwnProperty.call(source, field)) result[field] = source[field];
    return result;
  }, {});

const { resolveMasterFields } = require("../utils/masterDropdownFields");

const TOWER_FIELDS = [
  "towerName", "occupancy", "status", "heightM", "floors",
  "basements", "podiums", "builtUpArea",
  "occupancyId", "statusId",
];
const FLOOR_FIELDS = ["floorType", "floorTypeId", "floorLabel", "entryMode", "remarks"];
// FLOOR_TYPE system names that mean "an existing basement / ground / podium floor" in a request.
// Where a floor sits in the tower is read from floorZone (BASEMENT, GROUND, LOWER, UPPER).
const STRUCTURAL_FLOOR_TYPES = ["BASEMENT", "GROUND", "PODIUM"];

// units in these statuses occupy space and are counted
const LIVE_STATUSES = ["PLANNED", "ACTIVE"];

const FLOOR_LABEL_PREFIX = {
  REFUGE: "R", TERRACE: "T", SERVICE: "S", MEZZANINE: "M",
  PARKING: "PK", AMENITY: "A", COMMERCIAL: "C",
};
const floorLabelFor = (floorNo, floorType) => `${FLOOR_LABEL_PREFIX[floorType] || ""}${floorNo}`;

const pad2 = (n) => String(n).padStart(2, "0");

// 301, or 302-03 for a unit that takes 2 positions
const defaultUnitNo = (floorLabel, positionNo, span = 1) =>
  span > 1
    ? `${floorLabel}${pad2(positionNo)}-${pad2(positionNo + span - 1)}`
    : `${floorLabel}${pad2(positionNo)}`;

const UNIT_TYPE_ATTRIBUTES = [
  "id", "prospectProjectId", "code", "name", "category", "layoutKind", "levels", "combinesCount",
  "isCommonArea",
];

/* ------------------------------------------------------------------ */
/* Guards                                                              */
/* ------------------------------------------------------------------ */

const assertProjectEditable = async (prospectProjectId, transaction) => {
  const project = await ProspectProject.findByPk(prospectProjectId, {
    attributes: ["id", "prospectId"],
    transaction,
  });
  if (!project) throw httpError(404, "Prospect project not found.");

  const prospect = await Prospect.findByPk(project.prospectId, {
    attributes: ["id", "status", "convertedClientId"],
    transaction,
  });
  if (prospect?.status === "CONVERTED" || prospect?.convertedClientId) {
    throw httpError(409, "A converted prospect is read-only and cannot be edited.");
  }
  return project;
};

// A tower that became a project (partly converted prospect) is read-only; the prospect's
// other towers can still be edited.
const assertTowerNotConverted = async (towerId, transaction) => {
  const project = await Project.findOne({
    where: { sourceTowerId: towerId },
    attributes: ["id", "code"],
    include: [{ association: "sourceTower", attributes: ["id", "towerName"], required: false }],
    transaction,
  });
  if (project) {
    const towerName = project.sourceTower?.towerName || "This tower";
    throw httpError(409, `${towerName} is converted to project ${project.code} and is read-only.`);
  }
};



const ROOM_TYPE_INCLUDE = { association: "roomType", attributes: ["id", "name"] };

const loadRoomTypes = async (transaction) => {
  const rows = await MasterDropdownValue.findAll({
    where: { typeCode: MASTER_TYPE_CODES.ROOM_TYPE },
    attributes: ["id", "name"],
    transaction,
  });
  return new Map(rows.map((row) => [row.id, row.name]));
};


const loadFloorTypes = async (transaction) => {
  const rows = await MasterDropdownValue.findAll({
    where: { typeCode: MASTER_TYPE_CODES.FLOOR_TYPE },
    attributes: ["id", "name"],
    transaction,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const byName = new Map(rows.map((row) => [row.name.toUpperCase(), row]));

  const idFor = (name) => {
    const row = byName.get(String(name).toUpperCase());
    if (!row) {
      throw httpError(500, `Floor type ${name} is missing from the FLOOR_TYPE master values. Run the database migrations.`);
    }
    return row.id;
  };

  // Sets entry.floorTypeId and entry.floorType (master name) from whichever one was sent.
  const resolve = (entry) => {
    if (entry.floorTypeId !== undefined && entry.floorTypeId !== null) {
      const row = byId.get(Number(entry.floorTypeId));
      if (!row) throw httpError(400, `Floor type ID ${entry.floorTypeId} is not a valid FLOOR_TYPE value.`);
      entry.floorTypeId = row.id;
      entry.floorType = row.name;
    } else if (entry.floorType !== undefined && entry.floorType !== null) {
      const row = byName.get(String(entry.floorType).trim().toUpperCase());
      if (!row) throw httpError(400, `Floor type "${entry.floorType}" is not a valid FLOOR_TYPE value.`);
      entry.floorTypeId = row.id;
      entry.floorType = row.name;
    }
    return entry;
  };

  return { idFor, resolve };
};

// Rooms without a name get "Bedroom 1", "Bedroom 2" (or just "Bedroom" when there is one)
const fillDefaultRoomNames = (rooms, roomTypes) => {
  const unnamed = rooms.filter((room) => !room.name);
  const totals = {};
  unnamed.forEach((room) => { totals[room.roomTypeId] = (totals[room.roomTypeId] || 0) + 1; });
  const counters = {};
  unnamed.forEach((room) => {
    const typeName = roomTypes.get(room.roomTypeId) || "Room";
    counters[room.roomTypeId] = (counters[room.roomTypeId] || 0) + 1;
    room.name = totals[room.roomTypeId] > 1 ? `${typeName} ${counters[room.roomTypeId]}` : typeName;
  });
  return rooms;
};

// unit_type_rooms rows (with roomType) -> one room per physical room
const expandRoomTemplate = (templateRows) => {
  const rooms = [];
  const roomTypes = new Map();
  for (const row of templateRows) {
    roomTypes.set(row.roomTypeId, row.roomType?.name);
    for (let i = 0; i < row.roomCount; i++) {
      rooms.push({ roomTypeId: row.roomTypeId, name: null, levelNo: row.levelNo });
    }
  }
  fillDefaultRoomNames(rooms, roomTypes);
  return rooms.map((room, index) => ({ ...room, sortOrder: index + 1 }));
};

// Gives each unit the default rooms of its unit type
const createTemplateRooms = async (units, resolveType, transaction) => {
  const rows = units.flatMap((unit) =>
    resolveType.roomsFor(unit.unitTypeId).map((room) => ({ ...room, unitId: unit.id })));
  if (rows.length) await ProspectUnitRoom.bulkCreate(rows, { transaction });
};

// rooms === undefined: keep the current rooms, or reset them to the unit type's
// default rooms when the unit is new or its type changed.
// rooms = [...]: the list becomes the unit's rooms. Rooms with `id` are updated,
// rooms without `id` are created and rooms not sent are removed.
const syncUnitRooms = async (unit, type, rooms, resetToTemplate, ctx) => {
  const { transaction, resolveType, roomTypes } = ctx;

  if (rooms === undefined) {
    if (!resetToTemplate) return;
    await ProspectUnitRoom.destroy({ where: { unitId: unit.id }, transaction });
    await createTemplateRooms([unit], resolveType, transaction);
    return;
  }

  const existing = await ProspectUnitRoom.findAll({ where: { unitId: unit.id }, transaction });
  const existingById = new Map(existing.map((room) => [room.id, room]));

  const plans = rooms.map((room, index) => {
    const record = room.id !== undefined ? existingById.get(Number(room.id)) : null;
    if (room.id !== undefined && !record) {
      throw httpError(404, `Unit ${unit.unitNo}: room ${room.id} does not belong to this unit.`);
    }

    const roomTypeId = room.roomTypeId !== undefined ? Number(room.roomTypeId) : record?.roomTypeId;
    if (!roomTypes.has(roomTypeId)) {
      throw httpError(400, `Unit ${unit.unitNo}: room type ${room.roomTypeId ?? ""} is not a valid ROOM_TYPE value.`);
    }

    const levelNo = room.levelNo !== undefined ? Number(room.levelNo) : record?.levelNo ?? 1;
    if (levelNo > type.levels) {
      throw httpError(400, `Unit ${unit.unitNo}: ${type.name} has ${type.levels} level(s), so a room can't be on level ${levelNo}.`);
    }

    let name = typeof room.name === "string" && room.name.trim() ? room.name.trim() : null;
    if (!name && record && record.roomTypeId === roomTypeId) name = record.name;

    return { record, values: { roomTypeId, name, levelNo, sortOrder: index + 1 } };
  });
  fillDefaultRoomNames(plans.map((plan) => plan.values), roomTypes);

  const keepIds = new Set(plans.filter((plan) => plan.record).map((plan) => plan.record.id));
  const removeIds = existing.filter((room) => !keepIds.has(room.id)).map((room) => room.id);
  if (removeIds.length) await ProspectUnitRoom.destroy({ where: { id: removeIds }, transaction });

  const newRows = [];
  for (const { record, values } of plans) {
    if (record) {
      record.set(values);
      await record.save({ transaction });
    } else {
      newRows.push({ ...values, unitId: unit.id });
    }
  }
  if (newRows.length) await ProspectUnitRoom.bulkCreate(newRows, { transaction });
};

/* ------------------------------------------------------------------ */
/* Unit types                                                          */
/* ------------------------------------------------------------------ */

const unitTypeRoomsInclude = () => ({
  association: "rooms",
  attributes: ["id", "roomTypeId", "roomCount", "levelNo", "sortOrder"],
  separate: true,
  order: [["levelNo", "ASC"], ["sortOrder", "ASC"], ["id", "ASC"]],
  include: [ROOM_TYPE_INCLUDE],
});

// Replaces the default room layout of a unit type
const saveUnitTypeRooms = async (type, rooms, transaction) => {
  const roomTypes = await loadRoomTypes(transaction);
  const seen = new Set();

  const rows = rooms.map((room, index) => {
    const roomTypeId = Number(room.roomTypeId);
    const levelNo = room.levelNo !== undefined ? Number(room.levelNo) : 1;

    if (!roomTypes.has(roomTypeId)) {
      throw httpError(400, `Room type ${room.roomTypeId} is not a valid ROOM_TYPE value.`);
    }
    if (levelNo > type.levels) {
      throw httpError(400, `${type.name} has ${type.levels} level(s), so a room can't be on level ${levelNo}.`);
    }
    const key = `${roomTypeId}:${levelNo}`;
    if (seen.has(key)) {
      throw httpError(400, `${roomTypes.get(roomTypeId)} is listed twice for level ${levelNo}. Use roomCount instead.`);
    }
    seen.add(key);

    return {
      unitTypeId: type.id,
      roomTypeId,
      roomCount: Number(room.roomCount),
      levelNo,
      sortOrder: index + 1,
    };
  });

  await UnitTypeRoom.destroy({ where: { unitTypeId: type.id }, transaction });
  if (rows.length) await UnitTypeRoom.bulkCreate(rows, { transaction });
};

// Default room layout of a common-area unit type: one "Common Area" room.
const commonAreaRooms = async (transaction) => {
  const roomType = await MasterDropdownValue.findOne({
    where: { typeCode: MASTER_TYPE_CODES.ROOM_TYPE, name: COMMON_AREA_ROOM_TYPE },
    attributes: ["id"],
    transaction,
  });
  if (!roomType) {
    throw httpError(500, `Room type "${COMMON_AREA_ROOM_TYPE}" is missing from the ROOM_TYPE master values. Run the database migrations.`);
  }
  return [{ roomTypeId: roomType.id, roomCount: 1, levelNo: 1 }];
};

const findUnitTypeWithRooms = (id, transaction) =>
  UnitType.findByPk(id, { include: [unitTypeRoomsInclude()], transaction });

const unitTypeScope = (prospectProjectId) => ({
  [Op.or]: [
    { prospectProjectId: null },
    ...(prospectProjectId ? [{ prospectProjectId }] : []),
  ],
});

// Returns resolve({ unitTypeId | unitTypeCode }) for global + this project's types.
// A project's own type wins over a global type with the same code.
const loadUnitTypeResolver = async (prospectProjectId, transaction) => {
  const types = await UnitType.findAll({ where: unitTypeScope(prospectProjectId), transaction });
  const byId = new Map(types.map((type) => [type.id, type]));
  const byCode = new Map();
  types
    .slice()
    .sort((a, b) => (a.prospectProjectId === null ? -1 : 1) - (b.prospectProjectId === null ? -1 : 1))
    .forEach((type) => byCode.set(type.code.toUpperCase(), type));

  const resolve = ({ unitTypeId, unitTypeCode }) => {
    const type = unitTypeId !== undefined && unitTypeId !== null
      ? byId.get(Number(unitTypeId))
      : byCode.get(String(unitTypeCode || "").trim().toUpperCase());
    if (!type) {
      throw httpError(400, `Unit type "${unitTypeId ?? unitTypeCode ?? ""}" does not exist for this project.`);
    }
    return type;
  };
  resolve.byId = byId;

  // default rooms of each type, used when a flat is created
  const templateRows = types.length
    ? await UnitTypeRoom.findAll({
      where: { unitTypeId: types.map((type) => type.id) },
      include: [ROOM_TYPE_INCLUDE],
      order: [["unitTypeId", "ASC"], ["sortOrder", "ASC"], ["id", "ASC"]],
      transaction,
    })
    : [];
  const templates = new Map();
  templateRows.forEach((row) => {
    if (!templates.has(row.unitTypeId)) templates.set(row.unitTypeId, []);
    templates.get(row.unitTypeId).push(row);
  });
  resolve.roomsFor = (unitTypeId) => expandRoomTemplate(templates.get(unitTypeId) || []);

  return resolve;
};

const defaultSpan = (type) => (type.layoutKind === "COMBINED" ? type.combinesCount : 1);

const normalizeLayout = ({ layoutKind = "SIMPLE", levels, combinesCount }) => {
  if (layoutKind === "MULTI_LEVEL") {
    const value = levels ?? 2;
    if (value < 2) throw httpError(400, "A multi-floor unit type needs at least 2 levels.");
    return { layoutKind, levels: value, combinesCount: 1 };
  }
  if (layoutKind === "COMBINED") {
    const value = combinesCount ?? 2;
    if (value < 2) throw httpError(400, "A combined (Jodi) unit type needs at least 2 positions.");
    return { layoutKind, levels: 1, combinesCount: value };
  }
  return { layoutKind: "SIMPLE", levels: 1, combinesCount: 1 };
};

exports.listUnitTypes = ({ prospectProjectId } = {}) =>
  UnitType.findAll({
    where: unitTypeScope(prospectProjectId),
    include: [unitTypeRoomsInclude()],
    order: [["prospectProjectId", "ASC"], ["category", "ASC"], ["layoutKind", "ASC"], ["name", "ASC"]],
  });

exports.getUnitTypeById = async (id) => {
  const type = await findUnitTypeWithRooms(id);
  if (!type) throw httpError(404, "Unit type not found.");
  return type;
};

exports.createUnitType = (data) =>
  sequelize.transaction(async (t) => {
    const prospectProjectId = data.prospectProjectId ?? null;
    if (prospectProjectId) await assertProjectEditable(prospectProjectId, t);

    const code = data.code.trim().toUpperCase();
    const clash = await UnitType.findOne({
      where: {
        code,
        prospectProjectId: prospectProjectId
          ? { [Op.or]: [prospectProjectId, null] }
          : null,
      },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
  
    if (clash) throw httpError(409, `Unit type code ${code} already exists.`);

    const name = data.name.trim();
    // lobby, corridor, clubhouse ... (words in utils/commonArea.js)
    const isCommonArea = isCommonAreaType({ code, name });

    const type = await UnitType.create(
      {
        prospectProjectId,
        code,
        name,
        category: data.category || (isCommonArea ? "AMENITY" : "RESIDENTIAL"),
        ...normalizeLayout(data),
        isCommonArea,
      },
      { transaction: t }
    );


    let rooms = Array.isArray(data.rooms) ? data.rooms : undefined;
    if (isCommonArea && !rooms?.length) rooms = await commonAreaRooms(t);

    if (rooms) await saveUnitTypeRooms(type, rooms, t);
    return findUnitTypeWithRooms(type.id, t);
  });

exports.updateUnitType = (id, data) =>
  sequelize.transaction(async (t) => {
    const type = await UnitType.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!type) throw httpError(404, "Unit type not found.");
    if (type.prospectProjectId) await assertProjectEditable(type.prospectProjectId, t);

    const kindChanged = data.layoutKind !== undefined && data.layoutKind !== type.layoutKind;
    const layout = normalizeLayout({
      layoutKind: data.layoutKind ?? type.layoutKind,
      levels: data.levels ?? (kindChanged ? undefined : type.levels),
      combinesCount: data.combinesCount ?? (kindChanged ? undefined : type.combinesCount),
    });
    const layoutChanged =
      layout.layoutKind !== type.layoutKind ||
      layout.levels !== type.levels ||
      layout.combinesCount !== type.combinesCount;

    if (layoutChanged) {
      const inUse = await ProspectUnit.count({ where: { unitTypeId: id }, transaction: t });
      if (inUse) {
        throw httpError(409, `${type.name} is used by ${inUse} unit(s), so its layout can't be changed. You can still rename it.`);
      }
    }

    if (data.code !== undefined) {
      const code = data.code.trim().toUpperCase();
      if (code !== type.code) {
        const clash = await UnitType.findOne({
          where: {
            code,
            id: { [Op.ne]: id },
            prospectProjectId: type.prospectProjectId
              ? { [Op.or]: [type.prospectProjectId, null] }
              : null,
          },
          transaction: t,
        });
        if (clash) throw httpError(409, `Unit type code ${code} already exists.`);
        type.code = code;
      }
    }
    if (data.name !== undefined) type.name = data.name.trim();
    if (data.category !== undefined) type.category = data.category;
    type.set(layout);

    // Renaming can make a type a common area (or stop it being one).
    const wasCommonArea = type.isCommonArea;
    type.isCommonArea = isCommonAreaType({ code: type.code, name: type.name });

    await type.save({ transaction: t });

    // A common area always keeps at least one room: an empty room list, or a type
    // that just became a common area and has no rooms, gets one "Common Area" room.
    let rooms = Array.isArray(data.rooms) ? data.rooms : undefined;
    if (type.isCommonArea) {
      if (rooms && !rooms.length) {
        rooms = await commonAreaRooms(t);
      } else if (!rooms && !wasCommonArea &&
        !(await UnitTypeRoom.count({ where: { unitTypeId: type.id }, transaction: t }))) {
        rooms = await commonAreaRooms(t);
      }
    }

    // Changing the default rooms only affects flats created after this.
    if (rooms) {
      await saveUnitTypeRooms(type, rooms, t);
    } else if (layoutChanged) {
      const outside = await UnitTypeRoom.count({
        where: { unitTypeId: type.id, levelNo: { [Op.gt]: type.levels } },
        transaction: t,
      });
      if (outside) {
        throw httpError(400, `${type.name} now has ${type.levels} level(s), but some of its default rooms are on a higher level. Send rooms as well.`);
      }
    }

    return findUnitTypeWithRooms(type.id, t);
  });

exports.deleteUnitType = (id) =>
  sequelize.transaction(async (t) => {
    const type = await UnitType.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!type) throw httpError(404, "Unit type not found.");
    if (type.prospectProjectId) await assertProjectEditable(type.prospectProjectId, t);

    const inUse = await ProspectUnit.count({ where: { unitTypeId: id }, transaction: t });
    if (inUse) throw httpError(409, `${type.name} is used by ${inUse} unit(s) and can't be deleted.`);

    await type.destroy({ transaction: t });
    return type;
  });

/* ------------------------------------------------------------------ */
/* Floors                                                              */
/* ------------------------------------------------------------------ */

// Basements and ground are created from the tower's basements count.
const buildBaseFloors = ({ basements }, floorTypes) => {
  const basementCount = Number(basements) || 0;
  const floors = [];
  const typed = (floor) => ({ ...floor, floorTypeId: floorTypes.idFor(floor.floorType) });

  for (let i = basementCount; i >= 1; i--) {
    floors.push(typed({ floorNo: -i, floorLabel: `B${i}`, floorType: "BASEMENT", floorZone: "BASEMENT" }));
  }
  floors.push(typed({ floorNo: 0, floorLabel: "G", floorType: "GROUND", floorZone: "GROUND" }));
  return floors;
};

/* ---------------- Lower floors (podium, stilt ...) ---------------- */

// Label prefix of a lower floor type: PODIUM -> P1, STILT -> ST1,
// user-added types -> initials ("Service Floor" -> SF1) or the first 2 letters ("Parking" -> PA1).
const LOWER_LABEL_PREFIX = { PODIUM: "P", STILT: "ST" };
const MAX_LOWER_FLOORS = 50;

const lowerPrefixFor = (name) => {
  const upper = String(name || "").trim().toUpperCase();
  if (LOWER_LABEL_PREFIX[upper]) return LOWER_LABEL_PREFIX[upper];
  const words = upper.replace(/[^A-Z ]/g, " ").split(/\s+/).filter(Boolean);
  let prefix = words.length > 1 ? words.map((word) => word[0]).join("").slice(0, 4) : (words[0] || "").slice(0, 2);
  if (prefix.length < 2) prefix = `${prefix}L`.slice(0, 2).padEnd(2, "L");
  return prefix;
};

const loadLowerFloorTypes = async (transaction) => {
  const rows = await MasterDropdownValue.findAll({
    where: { typeCode: MASTER_TYPE_CODES.LOWER_FLOOR_TYPE },
    attributes: ["id", "name"],
    transaction,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const podium = rows.find((row) => row.name.toUpperCase() === "PODIUM") || null;
  return { byId, podium };
};

// Lower floors of a tower grouped by type, bottom to top: [{ floorTypeId, floorType, count }]
const groupLowerFloors = (floors) => {
  const groups = [];
  const byType = new Map();
  [...floors]
    .filter((floor) => floor.floorZone === "LOWER")
    .sort((a, b) => a.floorNo - b.floorNo)
    .forEach((floor) => {
      if (!byType.has(floor.floorTypeId)) {
        const group = { floorTypeId: floor.floorTypeId, floorType: floor.floorType, count: 0 };
        byType.set(floor.floorTypeId, group);
        groups.push(group);
      }
      byType.get(floor.floorTypeId).count += 1;
    });
  return groups;
};

// Old request format: only `podiums: n`. The saved lower floors are kept and the
// PODIUM row gets count n (added on top when the tower has no podiums yet).
const rowsFromPodiumCount = (existingLower, podiums, lowerTypes) => {
  const rows = groupLowerFloors(existingLower).map(({ floorTypeId, count }) => ({ floorTypeId, count }));
  const count = Number(podiums) || 0;
  if (!lowerTypes.podium) {
    if (!count) return rows;
    throw httpError(500, "Lower floor type PODIUM is missing from the LOWER_FLOOR_TYPE master values. Run the database migrations.");
  }
  const podiumRow = rows.find((row) => row.floorTypeId === lowerTypes.podium.id);
  if (podiumRow) podiumRow.count = count;
  else if (count) rows.push({ floorTypeId: lowerTypes.podium.id, count });
  return rows;
};

// Makes the tower's lower floors match `rows` ([{ floorTypeId, count }], bottom to top):
//  - saved floors of a type are reused (lowest first), so their ids, labels and units stay;
//  - missing floors are created (label = type prefix + next free number: P3, ST1 ...);
//  - extra floors are removed, unless they have units or the upper level of a duplex;
//  - floorNo is set 1, 2, 3 ... in row order.
// Returns the number of PODIUM floors (stored in prospect_towers.podiums).
const syncLowerFloors = async (towerRecord, existing, rows, lowerTypes, transaction) => {
  const seen = new Set();
  const plan = rows.map((row) => {
    const type = lowerTypes.byId.get(Number(row.floorTypeId));
    if (!type) throw httpError(400, `Lower floor type ID ${row.floorTypeId} is not a valid LOWER_FLOOR_TYPE value.`);
    if (seen.has(type.id)) throw httpError(400, `Lower floor type ${type.name} is added more than once. Use its count instead.`);
    seen.add(type.id);
    const count = Number(row.count) || 0;
    if (!Number.isInteger(count) || count < 0) throw httpError(400, `Count of ${type.name} must be a non-negative whole number.`);
    return { type, count };
  });

  const total = plan.reduce((sum, item) => sum + item.count, 0);
  if (total > MAX_LOWER_FLOORS) throw httpError(400, `A tower can have at most ${MAX_LOWER_FLOORS} lower floors.`);

  const savedByType = new Map();
  existing
    .filter((floor) => floor.floorZone === "LOWER")
    .sort((a, b) => a.floorNo - b.floorNo)
    .forEach((floor) => {
      if (!savedByType.has(floor.floorTypeId)) savedByType.set(floor.floorTypeId, []);
      savedByType.get(floor.floorTypeId).push(floor);
    });

  const slots = []; // { type, record | null }, bottom to top
  const extra = [];
  for (const { type, count } of plan) {
    const saved = savedByType.get(type.id) || [];
    savedByType.delete(type.id);
    saved.slice(0, count).forEach((record) => slots.push({ type, record }));
    extra.push(...saved.slice(count));
    for (let i = saved.length; i < count; i++) slots.push({ type, record: null });
  }
  savedByType.forEach((floors) => extra.push(...floors));

  if (extra.length) {
    const extraIds = extra.map((floor) => floor.id);
    const [unitCount, levelCount] = await Promise.all([
      ProspectUnit.count({ where: { floorId: extraIds }, transaction }),
      ProspectUnitLevel.count({ where: { floorId: extraIds }, transaction }),
    ]);
    if (unitCount || levelCount) {
      throw httpError(409, `Floor ${extra.map((floor) => floor.floorLabel).join(", ")} has units, so it can't be removed. Remove those units first.`);
    }
    await ProspectTowerFloor.destroy({ where: { id: extraIds }, transaction });
  }

  const extraIds = new Set(extra.map((floor) => floor.id));
  const takenLabels = new Set(
    existing.filter((floor) => !extraIds.has(floor.id)).map((floor) => floor.floorLabel)
  );
  const nextLabel = (prefix) => {
    let number = 1;
    while (takenLabels.has(`${prefix}${number}`)) number += 1;
    const label = `${prefix}${number}`;
    takenLabels.add(label);
    return label;
  };

  const toCreate = [];
  for (const [index, { type, record }] of slots.entries()) {
    const floorNo = index + 1;
    if (record) {
      if (record.floorNo !== floorNo) {
        await ProspectTowerFloor.update({ floorNo }, { where: { id: record.id }, transaction });
      }
    } else {
      toCreate.push({
        towerId: towerRecord.id,
        floorNo,
        floorLabel: nextLabel(lowerPrefixFor(type.name)),
        floorType: type.name,
        floorTypeId: type.id,
        floorZone: "LOWER",
      });
    }
  }
  if (toCreate.length) await ProspectTowerFloor.bulkCreate(toCreate, { transaction });

  return plan
    .filter(({ type }) => lowerTypes.podium && type.id === lowerTypes.podium.id)
    .reduce((sum, item) => sum + item.count, 0);
};

// Keeps upper floors directly above the lower floors: with L lower floors the lowest
// upper floor has floorNo L + 1. When lower floors are added or removed, every upper
// floor moves up / down by the difference. Their labels ("1", "2" ...) and flat
// numbers don't change, and units / levels point to floors by id.
const alignUpperFloors = async (towerRecord, lowerCount, transaction) => {
  const lowestUpper = await ProspectTowerFloor.min("floorNo", {
    where: { towerId: towerRecord.id, floorZone: "UPPER" },
    transaction,
  });
  if (lowestUpper === null || lowestUpper === undefined || !Number.isFinite(Number(lowestUpper))) return;

  const shift = lowerCount + 1 - Number(lowestUpper);
  if (!shift) return;

  await ProspectTowerFloor.increment("floorNo", {
    by: shift,
    where: { towerId: towerRecord.id, floorZone: "UPPER" },
    transaction,
  });
};

// Basements, ground and lower floors.
// lowerRows: [{ floorTypeId, count }] to set the lower floors, or null to leave them as they are.
const ensureStructuralFloors = async (towerRecord, { floorTypes, lowerTypes, lowerRows, podiumsSent }, transaction) => {
  const existing = await ProspectTowerFloor.findAll({
    where: { towerId: towerRecord.id },
    attributes: ["id", "floorNo", "floorLabel", "floorType", "floorTypeId", "floorZone"],
    transaction,
  });

  const existingLabels = new Set(existing.map((f) => f.floorLabel));
  const missing = buildBaseFloors(towerRecord, floorTypes)
    .filter((f) => !existingLabels.has(f.floorLabel));
  if (missing.length) {
    await ProspectTowerFloor.bulkCreate(
      missing.map((f) => ({ ...f, towerId: towerRecord.id })),
      { transaction }
    );
  }

  const rows = lowerRows ||
    (podiumsSent ? rowsFromPodiumCount(existing, towerRecord.podiums, lowerTypes) : null);
  if (!rows) return;

  const podiumCount = await syncLowerFloors(towerRecord, [...existing], rows, lowerTypes, transaction);
  const lowerCount = rows.reduce((sum, row) => sum + (Number(row.count) || 0), 0);
  await alignUpperFloors(towerRecord, lowerCount, transaction);

  if (towerRecord.podiums !== podiumCount) {
    towerRecord.podiums = podiumCount;
    await towerRecord.save({ transaction, fields: ["podiums"] });
  }
};

const entryModeFor = (entry) => {
  if (entry.entryMode) return entry.entryMode;
  if (Array.isArray(entry.units)) return "DETAILED";
  if (Array.isArray(entry.mix)) return "QUICK";
  return undefined;
};

// "5" -> 5, "R12" -> 12, "Club" -> null
const labelNumber = (label) => {
  const match = String(label || "").match(/(\d+)$/);
  return match ? Number(match[1]) : null;
};

// Upper floors are labelled from 1, after the lower floors: with 4 lower floors
// (podium, stilt ...) the first flat floor has floorNo 5 (its place in the stack) but label "1".
// label number = floorNo - offset. offset = number of lower floors, or for a tower that
// already has upper floors, the offset its top numbered floor uses (older towers
// were labelled with floorNo itself, offset 0, and keep that numbering).
const upperFloorLabelOffset = async (towerId, transaction) => {
  const upperFloors = await ProspectTowerFloor.findAll({
    where: { towerId, floorZone: "UPPER" },
    attributes: ["floorNo", "floorLabel"],
    order: [["floorNo", "DESC"]],
    transaction,
  });
  for (const floor of upperFloors) {
    const number = labelNumber(floor.floorLabel);
    if (number !== null) return floor.floorNo - number;
  }
  return ProspectTowerFloor.count({ where: { towerId, floorZone: "LOWER" }, transaction });
};

// Creates new floors above the current top floor, in request order.
// A copy entry with `repeat: n` creates n floors.
const createUpperFloors = async (towerRecord, entries, floorsByLabel, floorTypes, transaction) => {
  if (!entries.length) return [];

  const lastFloorNo = Number(
    await ProspectTowerFloor.max("floorNo", { where: { towerId: towerRecord.id }, transaction })
  );
  let floorNo = Number.isFinite(lastFloorNo) ? lastFloorNo : 0;
  const labelOffset = await upperFloorLabelOffset(towerRecord.id, transaction);
  const created = [];

  for (const entry of entries) {
    let source = null;
    if (entry.copyFromFloorLabel) {
      source = floorsByLabel.get(entry.copyFromFloorLabel);
      if (!source) {
        throw httpError(400, `Cannot copy floor ${entry.copyFromFloorLabel}: it does not exist in tower ${towerRecord.towerName}.`);
      }
    }
    const repeat = source ? entry.repeat || 1 : 1;

    for (let i = 0; i < repeat; i++) {
      floorNo += 1;
      const floorType = entry.floorType ||
        (source && source.floorZone === "UPPER" ? source.floorType : "TYPICAL");

      const record = await ProspectTowerFloor.create(
        {
          towerId: towerRecord.id,
          floorNo,
          floorType,
          floorTypeId: floorTypes.idFor(floorType),
          floorZone: "UPPER",
          floorLabel: (repeat === 1 && entry.floorLabel) || floorLabelFor(floorNo - labelOffset, floorType),
          entryMode: entryModeFor(entry) || (source ? source.entryMode : "QUICK"),
          copiedFromFloorId: source ? source.id : null,
          remarks: entry.remarks ?? null,
        },
        { transaction }
      );
      floorsByLabel.set(record.floorLabel, record);
      created.push({ entry, record, source });
    }
  }
  return created;
};

const escapeLike = (text) => text.replace(/[\\%_]/g, "\\$&");
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Unit numbers of common-area types: COMMON-1, COMMON-2 ... (prefix from the type
// code, see commonUnitNoPrefix), counted across the whole tower. Returns
// next(type) -> the next free number; numbers already in the tower are skipped.
const createCommonUnitNoAllocator = (towerId, transaction) => {
  const nextByPrefix = new Map();

  return async (type) => {
    const prefix = commonUnitNoPrefix(type.code);
    if (!nextByPrefix.has(prefix)) {
      const rows = await ProspectUnit.findAll({
        where: { towerId, unitNo: { [Op.like]: `${escapeLike(prefix)}-%` } },
        attributes: ["unitNo"],
        transaction,
      });
      const pattern = new RegExp(`^${escapeRegExp(prefix)}-(\\d+)$`, "i");
      const used = rows
        .map((row) => row.unitNo.match(pattern))
        .filter(Boolean)
        .map((match) => Number(match[1]));
      nextByPrefix.set(prefix, Math.max(0, ...used) + 1);
    }
    const number = nextByPrefix.get(prefix);
    nextByPrefix.set(prefix, number + 1);
    return `${prefix}-${number}`;
  };
};

// true when unitNo is a number this common-area type hands out (COMMON-3)
const isCommonUnitNoOf = (unitNo, type) =>
  new RegExp(`^${escapeRegExp(commonUnitNoPrefix(type.code))}-\\d+$`, "i").test(String(unitNo || ""));

const loadFloorContext = async (towerRecord, resolveType, roomTypes, transaction) => {
  const floors = await ProspectTowerFloor.findAll({
    where: { towerId: towerRecord.id },
    order: [["floorNo", "ASC"]],
    transaction,
  });
  return {
    towerRecord,
    resolveType,
    roomTypes,
    transaction,
    byId: new Map(floors.map((f) => [f.id, f])),
    byLabel: new Map(floors.map((f) => [f.floorLabel, f])),
    indexById: new Map(floors.map((f, i) => [f.id, i])),
    nextCommonUnitNo: createCommonUnitNoAllocator(towerRecord.id, transaction),
  };
};

/* ------------------------------------------------------------------ */
/* Units                                                               */
/* ------------------------------------------------------------------ */

// Positions on `floorId` already taken by the upper levels of duplex-type units below it
const upperLevelRanges = async (floorId, transaction) => {
  const levels = await ProspectUnitLevel.findAll({
    where: { floorId, levelNo: { [Op.gt]: 1 } },
    include: [{
      association: "unit",
      attributes: ["id", "positionNo", "positionSpan", "status"],
      where: { status: LIVE_STATUSES },
    }],
    transaction,
  });
  return levels.map((level) => [level.unit.positionNo, level.unit.positionSpan]);
};

const createPositionAllocator = (takenRanges = []) => {
  const taken = new Set();
  const mark = (positionNo, span) => {
    for (let p = positionNo; p < positionNo + span; p++) taken.add(p);
  };
  takenRanges.forEach(([positionNo, span]) => mark(positionNo, span));

  const next = (span) => {
    for (let start = 1; ; start++) {
      let free = true;
      for (let p = start; p < start + span; p++) {
        if (taken.has(p)) { free = false; break; }
      }
      if (free) {
        mark(start, span);
        return start;
      }
    }
  };
  return { mark, next };
};

const removeUnits = async (unitIds, transaction) => {
  if (!unitIds.length) return;
  // originals that were merged into a removed Jodi go with it
  await ProspectUnit.destroy({ where: { mergedIntoUnitId: unitIds }, transaction });
  await ProspectUnit.destroy({ where: { id: unitIds }, transaction });
};

const resolveLevels = (unit, type, levels, floor, ctx) => {
  if (levels.length !== type.levels) {
    throw httpError(400, `Unit ${unit.unitNo}: ${type.name} needs ${type.levels} levels, but ${levels.length} were sent.`);
  }

  const resolved = levels
    .map((level, i) => {
      const levelFloor = level.floorId !== undefined
        ? ctx.byId.get(Number(level.floorId))
        : ctx.byLabel.get(level.floorLabel);
      if (!levelFloor) {
        throw httpError(400, `Unit ${unit.unitNo}: floor ${level.floorId ?? level.floorLabel ?? "?"} of level ${level.levelNo ?? i + 1} is not in this tower.`);
      }
      return { levelNo: level.levelNo ?? i + 1, floor: levelFloor, carpetArea: level.carpetArea ?? null };
    })
    .sort((a, b) => a.levelNo - b.levelNo);

  resolved.forEach((level, i) => {
    if (level.levelNo !== i + 1) {
      throw httpError(400, `Unit ${unit.unitNo}: level numbers must run from 1 to ${type.levels}.`);
    }
  });

  if (resolved[0].floor.id !== floor.id) {
    throw httpError(400, `Unit ${unit.unitNo}: level 1 must be floor ${floor.floorLabel}, the floor the unit is entered on.`);
  }

  const baseIndex = ctx.indexById.get(floor.id);
  resolved.forEach((level, i) => {
    if (ctx.indexById.get(level.floor.id) !== baseIndex + i) {
      throw httpError(400, `Unit ${unit.unitNo}: level ${level.levelNo} must be on the floor directly above level ${level.levelNo - 1}.`);
    }
  });

  return resolved.map((level) => ({
    unitId: unit.id,
    floorId: level.floor.id,
    levelNo: level.levelNo,
    carpetArea: level.carpetArea,
  }));
};

const syncUnitLevels = async (unit, type, levels, mustSendLevels, floor, ctx) => {
  const { transaction } = ctx;

  if (type.layoutKind !== "MULTI_LEVEL") {
    if (Array.isArray(levels) && levels.length) {
      throw httpError(400, `Unit ${unit.unitNo}: ${type.name} is on one floor, so it can't have levels.`);
    }
    await ProspectUnitLevel.destroy({ where: { unitId: unit.id }, transaction });
    return;
  }

  if (levels === undefined) {
    if (mustSendLevels) {
      throw httpError(400, `Unit ${unit.unitNo}: ${type.name} spans ${type.levels} floors. Send its levels.`);
    }
    return; // keep the levels it already has
  }

  const rows = resolveLevels(unit, type, levels, floor, ctx);
  await ProspectUnitLevel.destroy({ where: { unitId: unit.id }, transaction });
  await ProspectUnitLevel.bulkCreate(rows, { transaction });
};

// Flat numbers are unique per tower. Checks `unitNos` against each other and against
// units elsewhere in the tower (except `ignoreIds`), so the user gets a clear message
// instead of a unique-index error.
const assertUnitNosFree = async (floor, unitNos, ignoreIds, transaction) => {
  const seen = new Set();
  for (const no of unitNos) {
    const key = no.toUpperCase();
    if (seen.has(key)) throw httpError(400, `Floor ${floor.floorLabel}: flat number ${no} is used more than once.`);
    seen.add(key);
  }
  if (!unitNos.length) return;

  const taken = await ProspectUnit.findOne({
    where: {
      towerId: floor.towerId,
      unitNo: unitNos,
      ...(ignoreIds.length ? { id: { [Op.notIn]: ignoreIds } } : {}),
    },
    attributes: ["unitNo"],
    include: [{ association: "floor", attributes: ["floorLabel"] }],
    transaction,
  });
  if (taken) {
    throw httpError(409, `Flat number ${taken.unitNo} is already used on floor ${taken.floor?.floorLabel ?? ""} of this tower.`);
  }
};

// QUICK mode: replace all units on the floor with `count` units of each type.
// `unitNos` (optional) gives the flat numbers of that row in order; blanks are auto-numbered.
const rebuildFloorFromMix = async (floor, mix, ctx) => {
  const { transaction, resolveType } = ctx;

  const existing = await ProspectUnit.findAll({
    where: { floorId: floor.id },
    attributes: ["id"],
    transaction,
  });
  await removeUnits(existing.map((u) => u.id), transaction);

  const allocator = createPositionAllocator(await upperLevelRanges(floor.id, transaction));
  const rows = [];

  for (const item of mix) {
    const type = resolveType(item);
    if (type.layoutKind === "MULTI_LEVEL") {
      throw httpError(400, `Floor ${floor.floorLabel}: ${type.name} spans more than one floor. Add it flat-wise with its levels instead of as a count.`);
    }
    const span = defaultSpan(type);
    const unitNos = Array.isArray(item.unitNos) ? item.unitNos : [];
    for (let i = 0; i < (Number(item.count) || 0); i++) {
      const positionNo = allocator.next(span);
      const customNo = typeof unitNos[i] === "string" ? unitNos[i].trim() : "";
      rows.push({
        towerId: floor.towerId,
        floorId: floor.id,
        unitTypeId: type.id,
        // common areas are always numbered COMMON-1, COMMON-2 ... (sent numbers are ignored)
        unitNo: type.isCommonArea
          ? await ctx.nextCommonUnitNo(type)
          : customNo || defaultUnitNo(floor.floorLabel, positionNo, span),
        positionNo,
        positionSpan: span,
        status: "PLANNED",
      });
    }
  }

  if (!rows.length) return;
  // this floor's old units were removed above, so nothing needs to be ignored
  await assertUnitNosFree(floor, rows.map((row) => row.unitNo), [], transaction);
  await ProspectUnit.bulkCreate(rows, { transaction });

  // every unit on this floor is new here; read them back for their real ids
  const created = await ProspectUnit.findAll({
    where: { floorId: floor.id },
    attributes: ["id", "unitTypeId"],
    transaction,
  });
  await createTemplateRooms(created, resolveType, transaction);
};

// Unit number of a unit in DETAILED mode.
// Common area: keeps its COMMON-n number, or gets the next one (sent numbers are ignored).
// Flat: the sent number, else its saved number, else the default (301).
// A flat that was a common area doesn't keep (or get sent back) its COMMON-n number.
const unitNoForPlan = async ({ payload, record, type, typeChanged, span, positionNo }, floor, ctx) => {
  if (type.isCommonArea) {
    return record && !typeChanged && isCommonUnitNoOf(record.unitNo, type)
      ? record.unitNo
      : ctx.nextCommonUnitNo(type);
  }

  const previousType = record ? ctx.resolveType.byId.get(record.unitTypeId) : null;
  const oldCommonNo = previousType?.isCommonArea ? record.unitNo : null;
  const sentNo = payload.unitNo && payload.unitNo !== oldCommonNo ? payload.unitNo : null;
  const savedNo = record && !oldCommonNo ? record.unitNo : null;
  return sentNo || savedNo || defaultUnitNo(floor.floorLabel, positionNo, span);
};

// DETAILED mode: the sent list becomes the floor's units.
// Units with `id` are updated, units without `id` are created, units not sent are removed.
// MERGED originals are left alone (use the combine / split APIs for those).
const syncFloorUnits = async (floor, units, ctx) => {
  const { transaction, resolveType } = ctx;

  const existing = await ProspectUnit.findAll({
    where: { floorId: floor.id, status: { [Op.ne]: "MERGED" } },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  const existingById = new Map(existing.map((u) => [u.id, u]));

  for (const unit of units) {
    if (unit.id !== undefined && !existingById.has(Number(unit.id))) {
      throw httpError(404, `Unit ${unit.id} was not found on floor ${floor.floorLabel}.`);
    }
  }

  const keepIds = new Set(units.filter((u) => u.id !== undefined).map((u) => Number(u.id)));
  await removeUnits(existing.filter((u) => !keepIds.has(u.id)).map((u) => u.id), transaction);

  const allocator = createPositionAllocator(await upperLevelRanges(floor.id, transaction));

  const plans = units.map((payload) => {
    const record = payload.id !== undefined ? existingById.get(Number(payload.id)) : null;
    const hasType = payload.unitTypeId !== undefined || payload.unitTypeCode !== undefined;
    if (!record && !hasType) {
      throw httpError(400, `Floor ${floor.floorLabel}: unit ${payload.unitNo || ""} needs a unitTypeId or unitTypeCode.`);
    }
    const type = hasType ? resolveType(payload) : resolveType.byId.get(record.unitTypeId);
    const typeChanged = Boolean(record) && record.unitTypeId !== type.id;
    const span = payload.positionSpan ??
      (record && !typeChanged ? record.positionSpan : defaultSpan(type));
    const positionNo = payload.positionNo ?? record?.positionNo;

    if (positionNo !== undefined) allocator.mark(positionNo, span);
    return { payload, record, type, typeChanged, span, positionNo };
  });

  for (const plan of plans) {
    if (plan.positionNo === undefined) plan.positionNo = allocator.next(plan.span);
  }
  for (const plan of plans) {
    plan.unitNo = await unitNoForPlan(plan, floor, ctx);
  }
  await assertUnitNosFree(
    floor,
    plans.map((plan) => plan.unitNo),
    plans.filter((plan) => plan.record).map((plan) => plan.record.id),
    transaction
  );

  for (const { payload, record, type, typeChanged, span, positionNo, unitNo } of plans) {
    const values = {
      unitTypeId: type.id,
      positionNo,
      positionSpan: span,
      unitNo,
    };
    if (payload.status !== undefined) values.status = payload.status;
    if (payload.meta !== undefined) values.meta = payload.meta;

    let unit = record;
    if (unit) {
      unit.set(values);
      await unit.save({ transaction });
    } else {
      unit = await ProspectUnit.create(
        { ...values, towerId: floor.towerId, floorId: floor.id },
        { transaction }
      );
    }

    await syncUnitLevels(unit, type, payload.levels, !record || typeChanged, floor, ctx);
    await syncUnitRooms(unit, type, payload.rooms, !record || typeChanged, ctx);
  }
};

// Copy the source floor's layout to a new floor. Units are renumbered for the new floor.
const copyFloorUnits = async (source, target, ctx) => {
  const { transaction } = ctx;

  const units = await ProspectUnit.findAll({
    where: { floorId: source.id, status: LIVE_STATUSES },
    include: [{ association: "unitType", attributes: ["id", "code", "name", "layoutKind", "isCommonArea"] }],
    order: [["positionNo", "ASC"]],
    transaction,
  });

  const multiLevel = units.find((u) => u.unitType.layoutKind === "MULTI_LEVEL");
  if (multiLevel) {
    throw httpError(400, `Floor ${source.floorLabel} has ${multiLevel.unitType.name} ${multiLevel.unitNo}, which spans more than one floor, so it can't be copied. Add those floors flat-wise.`);
  }

  if (!units.length) return;

  const newUnits = [];
  for (const u of units) {
    newUnits.push({
      towerId: target.towerId,
      floorId: target.id,
      unitTypeId: u.unitTypeId,
      // a copied common area gets the next COMMON-n of the tower
      unitNo: u.unitType.isCommonArea
        ? await ctx.nextCommonUnitNo(u.unitType)
        : defaultUnitNo(target.floorLabel, u.positionNo, u.positionSpan),
      positionNo: u.positionNo,
      positionSpan: u.positionSpan,
      status: "PLANNED",
      meta: u.meta,
    });
  }
  await ProspectUnit.bulkCreate(newUnits, { transaction });

  // copy each source flat's rooms (including per-flat changes) to the matching new flat
  const created = await ProspectUnit.findAll({
    where: { floorId: target.id },
    attributes: ["id", "positionNo"],
    transaction,
  });
  const newUnitIdByPosition = new Map(created.map((u) => [u.positionNo, u.id]));
  const positionBySourceId = new Map(units.map((u) => [u.id, u.positionNo]));

  const sourceRooms = await ProspectUnitRoom.findAll({
    where: { unitId: units.map((u) => u.id) },
    order: [["sortOrder", "ASC"], ["id", "ASC"]],
    transaction,
  });
  const rows = sourceRooms
    .map((room) => ({
      unitId: newUnitIdByPosition.get(positionBySourceId.get(room.unitId)),
      roomTypeId: room.roomTypeId,
      name: room.name,
      levelNo: room.levelNo,
      sortOrder: room.sortOrder,
    }))
    .filter((row) => row.unitId);
  if (rows.length) await ProspectUnitRoom.bulkCreate(rows, { transaction });
};

// No two live units may share a position on the same floor,
// counting the upper levels of duplex-type units on the floors above them.
const assertNoPositionOverlap = async (ctx) => {
  const { towerRecord, transaction } = ctx;

  const units = await ProspectUnit.findAll({
    where: { towerId: towerRecord.id, status: LIVE_STATUSES },
    attributes: ["id", "unitNo", "floorId", "positionNo", "positionSpan"],
    include: [{ association: "levels", attributes: ["floorId", "levelNo"], required: false }],
    transaction,
  });

  const byFloor = new Map();
  const place = (floorId, unit) => {
    if (!byFloor.has(floorId)) byFloor.set(floorId, []);
    byFloor.get(floorId).push(unit);
  };
  for (const unit of units) {
    place(unit.floorId, unit);
    for (const level of unit.levels) {
      if (level.levelNo > 1) place(level.floorId, unit);
    }
  }

  for (const [floorId, list] of byFloor) {
    list.sort((a, b) => a.positionNo - b.positionNo);
    let widest = null;
    for (const unit of list) {
      if (widest && unit.positionNo < widest.positionNo + widest.positionSpan) {
        const label = ctx.byId.get(floorId)?.floorLabel ?? floorId;
        throw httpError(400, `Units ${widest.unitNo} and ${unit.unitNo} overlap at position ${unit.positionNo} on floor ${label}.`);
      }
      if (!widest || unit.positionNo + unit.positionSpan > widest.positionNo + widest.positionSpan) {
        widest = unit;
      }
    }
  }
};



const upsertTowerDetails = async (projectRecord, towers, transaction) => {
  const resolveType = await loadUnitTypeResolver(projectRecord.id, transaction);
  const roomTypes = await loadRoomTypes(transaction);
  const floorTypes = await loadFloorTypes(transaction);
  const lowerTypes = await loadLowerFloorTypes(transaction);

  for (const tower of towers) {
    const { id: towerId, floorRecords = [], lowerFloors, ...towerDetails } = tower;

    // floorTypeId (or an old-style floorType name) -> both floorTypeId and floorType name
    for (const entry of floorRecords) {
      // A lower floor sent back with its LOWER_FLOOR_TYPE id: its type is set by `lowerFloors`,
      // so the id is dropped here (only entryMode / remarks / units of that floor are used).
      if (entry.floorTypeId !== undefined && entry.floorTypeId !== null &&
        lowerTypes.byId.has(Number(entry.floorTypeId))) {
        entry.sentLowerType = true;
        delete entry.floorTypeId;
        delete entry.floorType;
        continue;
      }
      floorTypes.resolve(entry);
      if (entry.id === undefined && STRUCTURAL_FLOOR_TYPES.includes(entry.floorType) &&
        !String(entry.floorLabel || "").trim()) {
        throw httpError(400, "floorLabel (for example G, B1, P1) is required to add units to a basement, ground or podium floor.");
      }
    }
    const towerValues = pickFields(towerDetails, TOWER_FIELDS);
    // with lowerFloors, podiums is worked out from the PODIUM row (old clients send only podiums)
    if (Array.isArray(lowerFloors)) delete towerValues.podiums;
    // checks occupancyId / statusId and fills occupancy / status text
    await resolveMasterFields("ProspectTower", towerValues, { transaction });
    let towerRecord;

    if (towerId !== undefined) {
      towerRecord = await ProspectTower.findOne({
        where: { id: towerId, prospectProjectId: projectRecord.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!towerRecord) throw httpError(404, "Tower not found for this prospect project");
      await assertTowerNotConverted(towerRecord.id, transaction);

      towerRecord.set(towerValues);
      await towerRecord.save({ transaction });
    } else {
      towerRecord = await ProspectTower.create(
        { ...towerValues, prospectProjectId: projectRecord.id },
        { transaction }
      );
    }

    await ensureStructuralFloors(
      towerRecord,
      {
        floorTypes,
        lowerTypes,
        lowerRows: Array.isArray(lowerFloors) ? lowerFloors : null,
        podiumsSent: towerValues.podiums !== undefined && towerValues.podiums !== null,
      },
      transaction
    );

    const floorsByLabel = new Map(
      (await ProspectTowerFloor.findAll({ where: { towerId: towerRecord.id }, transaction }))
        .map((f) => [f.floorLabel, f])
    );
    const work = [];

    // A new entry that points to a saved basement / ground / lower floor by its label
    // (to add units there): its type is BASEMENT / GROUND / PODIUM, or no type is sent.
    const isStructuralRef = (entry) => {
      if (entry.id !== undefined || !String(entry.floorLabel || "").trim()) return false;
      if (STRUCTURAL_FLOOR_TYPES.includes(entry.floorType)) return true;
      const record = floorsByLabel.get(entry.floorLabel);
      return !entry.floorType && !!record && record.floorZone !== "UPPER";
    };

    // 1. floors that already exist: by id, or basement / ground / lower floor by label
    for (const entry of floorRecords) {
      let record;
      let values;

      if (entry.id !== undefined) {
        record = await ProspectTowerFloor.findOne({
          where: { id: entry.id, towerId: towerRecord.id },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!record) throw httpError(404, "Floor not found for this tower");

        if (record.floorZone !== "UPPER") {
          // basement / ground / lower floor: type and label come from the tower's counts / lower floors
          values = pickFields(entry, ["entryMode", "remarks"]);
        } else {
          values = pickFields(entry, FLOOR_FIELDS);
          if (values.floorType && values.floorType !== record.floorType &&
            STRUCTURAL_FLOOR_TYPES.includes(values.floorType)) {
            throw httpError(400, `Floor ${record.floorLabel}: an upper floor can't become a basement, ground or podium floor.`);
          }
        }
      } else if (isStructuralRef(entry)) {
        record = floorsByLabel.get(entry.floorLabel);
        if (!record || record.floorZone === "UPPER") {
          throw httpError(400, `Floor ${entry.floorLabel} is not a basement, ground or lower floor of tower ${towerRecord.towerName}.`);
        }
        values = pickFields(entry, ["entryMode", "remarks"]);
      } else {
        continue; // new upper floor, handled below
      }

      const entryMode = entryModeFor(entry);
      if (entryMode) values.entryMode = entryMode;

      const oldLabel = record.floorLabel;
      record.set(values);
      await record.save({ transaction });
      if (oldLabel !== record.floorLabel) floorsByLabel.delete(oldLabel);
      floorsByLabel.set(record.floorLabel, record);

      work.push({ entry, record, source: null });
    }

    // 2. new upper floors (including copies)
    const newEntries = floorRecords.filter((f) => f.id === undefined && !isStructuralRef(f));
    const misplaced = newEntries.find((f) => f.sentLowerType);
    if (misplaced) {
      throw httpError(400, `Floor ${misplaced.floorLabel || ""}: lower floors (podium, stilt ...) are added with lowerFloors, not as upper floors.`.replace(" :", ":"));
    }
    const created = await createUpperFloors(towerRecord, newEntries, floorsByLabel, floorTypes, transaction);
    work.push(...created);

    // 3. units, in request order
    const ctx = await loadFloorContext(towerRecord, resolveType, roomTypes, transaction);
    const pending = new Set(work.map((w) => w.record.id));

    for (const { entry, record, source } of work) {
      const floor = ctx.byId.get(record.id);

      if (source) {
        if (pending.has(source.id)) {
          throw httpError(400, `Floor ${source.floorLabel} must be listed before the floors copied from it.`);
        }
        await copyFloorUnits(source, floor, ctx);
      } else if (Array.isArray(entry.units)) {
        await syncFloorUnits(floor, entry.units, ctx);
      } else if (Array.isArray(entry.mix)) {
        await rebuildFloorFromMix(floor, entry.mix, ctx);
      }

      pending.delete(record.id);
    }

    await assertNoPositionOverlap(ctx);

    if (towerValues.floors === undefined && (towerId === undefined || created.length)) {
      towerRecord.floors = await ProspectTowerFloor.count({
        where: { towerId: towerRecord.id, floorZone: "UPPER" },
        transaction,
      });
      await towerRecord.save({ transaction, fields: ["floors"] });
    }
  }

  return ProspectTower.count({
    where: { prospectProjectId: projectRecord.id },
    transaction,
  });
};

/* ------------------------------------------------------------------ */
/* Combine (Jodi) / split                                              */
/* ------------------------------------------------------------------ */

const loadEditableTower = async (towerId, transaction) => {
  const tower = await ProspectTower.findByPk(towerId, { transaction });
  if (!tower) throw httpError(404, "Tower not found.");
  await assertProjectEditable(tower.prospectProjectId, transaction);
  await assertTowerNotConverted(tower.id, transaction);
  return tower;
};

const unitInclude = () => [
  { association: "unitType", attributes: UNIT_TYPE_ATTRIBUTES },
  {
    association: "levels",
    separate: true,
    order: [["levelNo", "ASC"]],
    include: [{ association: "floor", attributes: ["id", "floorNo", "floorLabel"] }],
  },
  {
    association: "rooms",
    attributes: ["id", "roomTypeId", "name", "levelNo", "sortOrder"],
    separate: true,
    order: [["levelNo", "ASC"], ["sortOrder", "ASC"], ["id", "ASC"]],
    include: [ROOM_TYPE_INCLUDE],
  },
  { association: "mergedFrom", attributes: ["id", "unitNo", "unitTypeId", "positionNo", "positionSpan", "status"] },
];

exports.combineUnits = ({ unitIds, unitTypeId, unitTypeCode, unitNo, mode = "KEEP" }) =>
  sequelize.transaction(async (t) => {
    const ids = [...new Set(unitIds.map(Number))];
    if (ids.length < 2) throw httpError(400, "Select at least 2 units to combine.");

    const units = await ProspectUnit.findAll({ where: { id: ids }, transaction: t, lock: t.LOCK.UPDATE });
    if (units.length !== ids.length) throw httpError(404, "One or more units were not found.");

    const { floorId, towerId } = units[0];
    if (units.some((u) => u.floorId !== floorId)) {
      throw httpError(400, "Only units on the same floor can be combined.");
    }
    if (units.some((u) => !LIVE_STATUSES.includes(u.status))) {
      throw httpError(400, "Merged or cancelled units can't be combined.");
    }

    const tower = await loadEditableTower(towerId, t);
    const resolveType = await loadUnitTypeResolver(tower.prospectProjectId, t);

    const multiLevel = units.find((u) => resolveType.byId.get(u.unitTypeId)?.layoutKind === "MULTI_LEVEL");
    if (multiLevel) throw httpError(400, `Unit ${multiLevel.unitNo} spans more than one floor and can't be combined.`);

    const type = resolveType({ unitTypeId, unitTypeCode });
    if (type.layoutKind !== "COMBINED") {
      throw httpError(400, `${type.name} is not a combined (Jodi) unit type.`);
    }

    const sorted = units.slice().sort((a, b) => a.positionNo - b.positionNo);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      if (sorted[i].positionNo !== prev.positionNo + prev.positionSpan) {
        throw httpError(400, `Units ${prev.unitNo} and ${sorted[i].unitNo} are not next to each other.`);
      }
    }

    const positionNo = sorted[0].positionNo;
    const positionSpan = sorted.reduce((sum, u) => sum + u.positionSpan, 0);
    if (positionSpan !== type.combinesCount) {
      throw httpError(400, `${type.name} takes ${type.combinesCount} positions, but the selected units take ${positionSpan}.`);
    }
    const floor = await ProspectTowerFloor.findByPk(floorId, { transaction: t });

    // Rooms of the combined unit: the Jodi type's default rooms, or else all rooms of
    // the original flats. Read before REPLACE deletes the originals.
    let combinedRooms = resolveType.roomsFor(type.id);
    if (!combinedRooms.length) {
      const order = new Map(sorted.map((u, i) => [u.id, i]));
      const originalRooms = (await ProspectUnitRoom.findAll({
        where: { unitId: ids },
        include: [ROOM_TYPE_INCLUDE],
        order: [["sortOrder", "ASC"], ["id", "ASC"]],
        transaction: t,
      })).sort((a, b) => order.get(a.unitId) - order.get(b.unitId));

      const roomTypeNames = new Map(originalRooms.map((room) => [room.roomTypeId, room.roomType?.name]));
      combinedRooms = fillDefaultRoomNames(
        originalRooms.map((room) => ({ roomTypeId: room.roomTypeId, name: null, levelNo: 1 })),
        roomTypeNames
      ).map((room, index) => ({ ...room, sortOrder: index + 1 }));
    }

    if (mode === "REPLACE") {
      await removeUnits(ids, t);
    }

    const combined = await ProspectUnit.create(
      {
        towerId,
        floorId,
        unitTypeId: type.id,
        unitNo: unitNo || defaultUnitNo(floor.floorLabel, positionNo, positionSpan),
        positionNo,
        positionSpan,
        status: "PLANNED",
      },
      { transaction: t }
    );

    if (combinedRooms.length) {
      await ProspectUnitRoom.bulkCreate(
        combinedRooms.map((room) => ({ ...room, unitId: combined.id })),
        { transaction: t }
      );
    }

    if (mode !== "REPLACE") {
      await ProspectUnit.update(
        { status: "MERGED", mergedIntoUnitId: combined.id },
        { where: { id: ids }, transaction: t }
      );
    }

    if (floor.entryMode !== "DETAILED") {
      floor.entryMode = "DETAILED";
      await floor.save({ transaction: t, fields: ["entryMode"] });
    }

    return ProspectUnit.findByPk(combined.id, { include: unitInclude(), transaction: t });
  });

exports.splitUnit = (unitId) =>
  sequelize.transaction(async (t) => {
    const unit = await ProspectUnit.findByPk(unitId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!unit) throw httpError(404, "Unit not found.");
    await loadEditableTower(unit.towerId, t);

    const originals = await ProspectUnit.findAll({
      where: { mergedIntoUnitId: unit.id },
      attributes: ["id"],
      transaction: t,
    });
    if (!originals.length) {
      throw httpError(400, `Unit ${unit.unitNo} has no original units to restore. Edit the floor to change it instead.`);
    }

    // restore originals first: deleting the combined unit would clear their link
    await ProspectUnit.update(
      { status: "PLANNED", mergedIntoUnitId: null },
      { where: { mergedIntoUnitId: unit.id }, transaction: t }
    );
    await unit.destroy({ transaction: t });

    return ProspectUnit.findAll({
      where: { id: originals.map((u) => u.id) },
      include: unitInclude(),
      order: [["positionNo", "ASC"]],
      transaction: t,
    });
  });

const floorRecordsInclude = () => ({
  association: "floorRecords",
  separate: true,
  order: [["floorNo", "ASC"]],
  include: [
    {
      association: "units",
      separate: true,
      order: [["positionNo", "ASC"]],
      include: unitInclude(),
    },
    {
      association: "unitLevels",
      separate: true,
      where: { levelNo: { [Op.gt]: 1 } },
      required: false,
      include: [{
        association: "unit",
        attributes: ["id", "unitNo", "floorId", "unitTypeId", "positionNo", "positionSpan", "status"],
        include: [{ association: "unitType", attributes: UNIT_TYPE_ATTRIBUTES }],
      }],
    },
  ],
});

const summarizeUnits = (units) => {
  const byType = new Map();
  const byCategory = {};
  let totalUnits = 0;

  for (const unit of units) {
    if (!LIVE_STATUSES.includes(unit.status)) continue;
    totalUnits += 1;

    const type = unit.unitType || {};
    if (!byType.has(unit.unitTypeId)) {
      byType.set(unit.unitTypeId, {
        unitTypeId: unit.unitTypeId,
        code: type.code,
        name: type.name,
        category: type.category,
        layoutKind: type.layoutKind,
        count: 0,
      });
    }
    byType.get(unit.unitTypeId).count += 1;
    if (type.category) byCategory[type.category] = (byCategory[type.category] || 0) + 1;
  }

  return { totalUnits, byCategory, byType: [...byType.values()] };
};

// { Bedroom: 2, Study: 1, Hall: 1, ... }
const summarizeRooms = (rooms = []) =>
  rooms.reduce((summary, room) => {
    const key = room.roomType?.name || "Other";
    summary[key] = (summary[key] || 0) + 1;
    return summary;
  }, {});

const attachTowerSummary = (tower) => {
  const allUnits = [];
  for (const floor of tower.floorRecords || []) {
    (floor.units || []).forEach((unit) => { unit.roomSummary = summarizeRooms(unit.rooms); });
    floor.unitSummary = summarizeUnits(floor.units || []);
    allUnits.push(...(floor.units || []));
  }
  tower.unitSummary = summarizeUnits(allUnits);
  // lower floors grouped by type, bottom to top: [{ floorTypeId, floorType, count }]
  tower.lowerFloors = groupLowerFloors(tower.floorRecords || []);
  return tower;
};

// prospect instance -> plain JSON with unitSummary on every tower and floor
const withUnitSummaries = (prospect) => {
  if (!prospect) return prospect;
  const data = typeof prospect.toJSON === "function" ? prospect.toJSON() : prospect;
  // Prospect.project is hasMany, so `project` is an array (kept as an object for safety)
  const projects = Array.isArray(data.project) ? data.project : [data.project].filter(Boolean);
  projects.forEach((project) => (project.towers || []).forEach(attachTowerSummary));
  return data;
};

exports.getTowerWithUnits = async (towerId) => {
  const tower = await ProspectTower.findByPk(towerId, { include: [floorRecordsInclude()] });
  return tower ? attachTowerSummary(tower.toJSON()) : null;
};

exports.httpError = httpError;
exports.pickFields = pickFields;
exports.assertProjectEditable = assertProjectEditable;
exports.assertTowerNotConverted = assertTowerNotConverted;
exports.upsertTowerDetails = upsertTowerDetails;
exports.floorRecordsInclude = floorRecordsInclude;
exports.attachTowerSummary = attachTowerSummary;
exports.withUnitSummaries = withUnitSummaries;
exports.STRUCTURAL_FLOOR_TYPES = STRUCTURAL_FLOOR_TYPES;
