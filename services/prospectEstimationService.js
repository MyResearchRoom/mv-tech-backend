const { Op } = require("sequelize");
const {
  sequelize,
  Prospect,
  ProspectProject,
  ProspectTower,
  ProspectTowerFloor,
  ProspectUnit,
  ProspectUnitRoom,
  ProspectEstimation,
  ProspectEstimationItem,
  ProspectEstimationRoomItem,
  MasterList,
  Project,
} = require("../models");
const { logActivity } = require("./activityLogService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");

/*
 * Flow
 *  - Items are assigned to rooms with a quantity (prospect_estimation_room_items, no price).
 *  - After every room change, rebuildSummary() keeps one ITEM row per master list item in
 *    prospect_estimation_items with the total quantity. Prices and GST % entered by the user
 *    are kept; new items start at price 0 with the master list GST % and the master list
 *    labour & installation charge (editable afterwards through the prices).
 *  - Other charges are OTHER_CHARGE rows in the same table.
 *  - recalculateTotals() works out taxable / GST / total per row and the header totals.
 *
 * Versions
 *  - DRAFT: edits change the same estimation.
 *  - SENT or REJECTED: the first edit copies everything into the next version (DRAFT),
 *    marks the old one SUPERSEDED, and the edit is saved into the new version.
 *  - APPROVED / SUPERSEDED: read-only.
 */

const LIVE_UNIT_STATUSES = ["PLANNED", "ACTIVE"];
const NEEDS_NEW_VERSION = ["SENT", "REJECTED"];
const MAX_QUANTITY = 99999999.99;
const EARLY_PROSPECT_STATUSES = ["PROSPECT_CREATED", "DRAWINGS_RECEIVED", "DRAWINGS_UPLODED"];

const httpError = (status, message) => Object.assign(new Error(message), { status });

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// labour & installation is one charge per unit, with its own GST %
const calculateLine = (quantity, unitPrice, gstRate, labourInstallationCharge, labourInstallationGstPercent) => {
  const taxableAmount = round2(Number(quantity) * Number(unitPrice));
  const gstAmount = round2((taxableAmount * Number(gstRate)) / 100);
  const labourInstallationAmount = round2(Number(quantity) * Number(labourInstallationCharge || 0));
  const labourInstallationGstAmount = round2(
    (labourInstallationAmount * Number(labourInstallationGstPercent || 0)) / 100
  );
  return {
    taxableAmount,
    gstAmount,
    labourInstallationAmount,
    labourInstallationGstAmount,
    totalPrice: round2(taxableAmount + gstAmount + labourInstallationAmount + labourInstallationGstAmount),
  };
};

const estimationCodeFor = (projectId, towerId, version) => `EST-P${projectId}-T${towerId}-V${version}`;

// Activity Timeline of the estimation's prospect: "Estimation EST-P1-T2-V2 (Tower A) sent"
const logEstimation = async (estimation, action, text, userId, transaction, extra = {}) => {
  const tower = await ProspectTower.findByPk(estimation.towerId, { attributes: ["id", "towerName"], transaction });
  await logActivity(
    {
      entityType: "prospect",
      entityId: estimation.prospectId,
      action,
      details: `Estimation ${estimation.estimationCode}${tower ? ` (${tower.towerName})` : ""} ${text}`,
      metadata: {
        estimationId: estimation.id,
        estimationCode: estimation.estimationCode,
        version: estimation.version,
        towerId: estimation.towerId,
        towerName: tower?.towerName,
        ...extra,
      },
      userId,
    },
    transaction
  );
};

const markProspectInProgress = (prospectId, transaction) =>
  Prospect.update(
    { status: "ESTIMATION_IN_PROGRESS" },
    { where: { id: prospectId, status: EARLY_PROSPECT_STATUSES }, transaction }
  );

// towerId: in a partly converted prospect, a tower that is already a project is read-only too
const assertProspectNotConverted = async (prospectId, transaction, towerId = null) => {
  const prospect = await Prospect.findByPk(prospectId, {
    attributes: ["id", "status", "convertedClientId"],
    transaction,
  });
  if (!prospect) throw httpError(404, "Prospect not found.");
  if (prospect.status === "CONVERTED" || prospect.convertedClientId) {
    throw httpError(409, "A converted prospect is read-only. Its estimation can't be changed.");
  }
  if (towerId) {
    const project = await Project.findOne({ where: { sourceTowerId: towerId }, attributes: ["id", "code"], transaction });
    if (project) {
      throw httpError(409, `This tower is converted to project ${project.code}. Its estimation can't be changed.`);
    }
  }
};

const findLatestVersion = (towerId, transaction) =>
  ProspectEstimation.findOne({
    where: { towerId },
    order: [["version", "DESC"]],
    transaction,
    lock: transaction ? transaction.LOCK.UPDATE : undefined,
  });

/* ------------------------------------------------------------------ */
/* ③ Totals                                                             */
/* ------------------------------------------------------------------ */

const recalculateTotals = async (estimation, transaction) => {
  const lines = await ProspectEstimationItem.findAll({
    where: { estimationId: estimation.id },
    transaction,
  });

  let subTotal = 0;
  let gstTotal = 0;
  let labourTotal = 0;
  let grandTotal = 0;

  for (const line of lines) {
    const values = calculateLine(
      line.quantity,
      line.unitPrice,
      line.gstRate,
      line.labourInstallationCharge,
      line.labourInstallationGstPercent
    );
    if (Object.keys(values).some((key) => Number(line[key]) !== values[key])) {
      await line.update(values, { transaction });
    }
    subTotal += values.taxableAmount;
    // GST total covers material GST and labour & installation GST
    gstTotal += values.gstAmount + values.labourInstallationGstAmount;
    labourTotal += values.labourInstallationAmount;
    grandTotal += values.totalPrice;
  }

  await estimation.update(
    {
      subTotal: round2(subTotal),
      gstTotal: round2(gstTotal),
      labourTotal: round2(labourTotal),
      grandTotal: round2(grandTotal),
    },
    { transaction }
  );
};

/* ------------------------------------------------------------------ */
/* ② Summary (one ITEM row per master list item)                       */
/* ------------------------------------------------------------------ */

const rebuildSummary = async (estimation, transaction) => {
  const sums = await ProspectEstimationRoomItem.findAll({
    attributes: ["masterListId", [sequelize.fn("SUM", sequelize.col("quantity")), "totalQuantity"]],
    where: { estimationId: estimation.id },
    group: ["masterListId"],
    raw: true,
    transaction,
  });
  const totals = new Map(sums.map((row) => [Number(row.masterListId), round2(row.totalQuantity)]));

  const existing = await ProspectEstimationItem.findAll({
    where: { estimationId: estimation.id, lineType: "ITEM" },
    transaction,
  });
  const existingByItem = new Map(existing.map((line) => [line.masterListId, line]));

  // items no longer in any room
  const removeIds = existing.filter((line) => !totals.has(line.masterListId)).map((line) => line.id);
  if (removeIds.length) {
    await ProspectEstimationItem.destroy({ where: { id: removeIds }, transaction });
  }

  // quantity changes (price and GST % are kept)
  for (const [masterListId, quantity] of totals) {
    const line = existingByItem.get(masterListId);
    if (line && Number(line.quantity) !== quantity) {
      await line.update({ quantity }, { transaction });
    }
  }

  // new items: price 0, GST % and labour & installation charge from the master list
  // (the labour charge is only a starting value: it can be changed per estimation in prices)
  const newIds = [...totals.keys()].filter((id) => !existingByItem.has(id));
  if (newIds.length) {
    const masters = await MasterList.findAll({ where: { id: newIds }, transaction });
    await ProspectEstimationItem.bulkCreate(
      masters.map((master) => ({
        estimationId: estimation.id,
        lineType: "ITEM",
        masterListId: master.id,
        itemCode: master.itemCode,
        name: master.productName,
        brand: master.brand,
        modelNumber: master.modelNumber,
        hsnCode: master.hsnCode,
        unit: master.unit,
        quantity: totals.get(master.id),
        unitPrice: 0,
        gstRate: master.gstRate === null ? 0 : Number(master.gstRate),
        labourInstallationCharge: round2(master.labourAndInstallationCharges || 0),
        labourInstallationGstPercent: round2(master.gstForLabourAndInstallationCharges || 0),
      })),
      { transaction }
    );
  }

  await recalculateTotals(estimation, transaction);
};

/* ------------------------------------------------------------------ */
/* ① Editable estimation (creates the next version when needed)         */
/* ------------------------------------------------------------------ */

// Copies header, room items and summary rows (prices, GST, charges) into version n + 1.
// Returns the new estimation and a map old item id -> new item id.
const createNextVersion = async (source, userId, transaction) => {
  const version = source.version + 1;
  const next = await ProspectEstimation.create(
    {
      prospectId: source.prospectId,
      prospectProjectId: source.prospectProjectId,
      towerId: source.towerId,
      estimationCode: estimationCodeFor(source.prospectProjectId, source.towerId, version),
      version,
      status: "DRAFT",
      copiedFromEstimationId: source.id,
      subTotal: source.subTotal,
      labourTotal: source.labourTotal,
      gstTotal: source.gstTotal,
      grandTotal: source.grandTotal,
      remarks: source.remarks,
      createdBy: userId,
    },
    { transaction }
  );

  const roomItems = await ProspectEstimationRoomItem.findAll({
    where: { estimationId: source.id },
    raw: true,
    transaction,
  });
  if (roomItems.length) {
    await ProspectEstimationRoomItem.bulkCreate(
      roomItems.map(({ id, createdAt, updatedAt, ...row }) => ({ ...row, estimationId: next.id })),
      { transaction }
    );
  }

  // one by one, so each new id is known for certain (used to map ids sent by the client)
  const itemIdMap = new Map();
  const lines = await ProspectEstimationItem.findAll({
    where: { estimationId: source.id },
    order: [["id", "ASC"]],
    raw: true,
    transaction,
  });
  // prices, GST and labour & installation charges are copied with the rows
  for (const { id, createdAt, updatedAt, ...row } of lines) {
    const copy = await ProspectEstimationItem.create({ ...row, estimationId: next.id }, { transaction });
    itemIdMap.set(id, copy.id);
  }

  await source.update({ status: "SUPERSEDED" }, { transaction });
  await logEstimation(next, ACTIVITY_ACTIONS.ESTIMATION_REVISED, `created as a new version of ${source.estimationCode}`, userId, transaction, {
    previousEstimationId: source.id,
  });
  return { estimation: next, itemIdMap };
};

const getEditableEstimation = async (estimationId, userId, transaction) => {
  const estimation = await ProspectEstimation.findByPk(estimationId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!estimation) throw httpError(404, "Estimation not found.");

  await assertProspectNotConverted(estimation.prospectId, transaction, estimation.towerId);

  if (estimation.status === "APPROVED") {
    throw httpError(409, `${estimation.estimationCode} is approved and can't be changed.`);
  }
  if (estimation.status === "SUPERSEDED") {
    throw httpError(409, `${estimation.estimationCode} is an old version. Edit the latest version instead.`);
  }

  const latest = await findLatestVersion(estimation.towerId, transaction);
  if (latest.id !== estimation.id) {
    throw httpError(409, `${estimation.estimationCode} is not the latest version. Edit ${latest.estimationCode} instead.`);
  }

  if (NEEDS_NEW_VERSION.includes(estimation.status)) {
    const { estimation: next, itemIdMap } = await createNextVersion(estimation, userId, transaction);
    return { estimation: next, newVersionCreated: true, previousEstimationId: estimation.id, itemIdMap };
  }

  return { estimation, newVersionCreated: false, previousEstimationId: null, itemIdMap: new Map() };
};

// Runs `work` on the editable estimation inside one transaction.
const editEstimation = (estimationId, userId, work) =>
  sequelize.transaction(async (transaction) => {
    const ctx = await getEditableEstimation(estimationId, userId, transaction);
    const mapItemId = (id) => ctx.itemIdMap.get(Number(id)) ?? Number(id);
    await work({ ...ctx, mapItemId, transaction });
    await markProspectInProgress(ctx.estimation.prospectId, transaction);
    return {
      estimationId: ctx.estimation.id,
      newVersionCreated: ctx.newVersionCreated,
      previousEstimationId: ctx.previousEstimationId,
    };
  });

/* ------------------------------------------------------------------ */
/* Rooms                                                               */
/* ------------------------------------------------------------------ */

// Rooms of live flats (PLANNED / ACTIVE) in the tower, with their floor.
// A room on the upper level of a duplex belongs to that level's floor.
const loadTowerRooms = async (towerId, filters, transaction) => {
  const roomWhere = {};
  if (filters.roomIds) roomWhere.id = filters.roomIds;
  if (filters.roomTypeIds) roomWhere.roomTypeId = filters.roomTypeIds;

  const unitWhere = { towerId, status: LIVE_UNIT_STATUSES };
  if (filters.unitIds) unitWhere.id = filters.unitIds;
  if (filters.unitTypeIds) unitWhere.unitTypeId = filters.unitTypeIds;

  const [rooms, floors] = await Promise.all([
    ProspectUnitRoom.findAll({
      where: roomWhere,
      attributes: ["id", "unitId", "roomTypeId", "name", "levelNo"],
      include: [{
        association: "unit",
        required: true,
        attributes: ["id", "unitNo", "floorId", "unitTypeId"],
        where: unitWhere,
        include: [{ association: "levels", attributes: ["floorId", "levelNo"], required: false }],
      }],
      transaction,
    }),
    ProspectTowerFloor.findAll({
      where: { towerId },
      attributes: ["id", "floorNo", "floorLabel"],
      transaction,
    }),
  ]);
  const floorsById = new Map(floors.map((floor) => [floor.id, floor]));

  const result = new Map();
  for (const room of rooms) {
    const level = room.levelNo > 1
      ? (room.unit.levels || []).find((l) => l.levelNo === room.levelNo)
      : null;
    const floorId = level ? level.floorId : room.unit.floorId;
    if (filters.floorIds && !filters.floorIds.includes(floorId)) continue;

    const floorLabel = floorsById.get(floorId)?.floorLabel ?? null;
    result.set(room.id, {
      key: room.id,
      label: `${room.unit.unitNo} ${room.name}`,
      roomId: room.id,
      unitId: room.unit.id,
      floorId,
      floorLabel,
      unitNo: room.unit.unitNo,
      roomName: room.name,
    });
  }
  return result;
};

// Floors of the tower (any type: basement, podium, ground, typical ...) for floor-level items.
const loadTowerFloors = async (towerId, floorIds, transaction) => {
  const floors = await ProspectTowerFloor.findAll({
    where: { towerId, id: floorIds },
    attributes: ["id", "floorLabel"],
    transaction,
  });
  return new Map(floors.map((floor) => [floor.id, {
    key: floor.id,
    label: `floor ${floor.floorLabel}`,
    roomId: null,
    unitId: null,
    floorId: floor.id,
    floorLabel: floor.floorLabel,
    unitNo: null,
    roomName: null,
  }]));
};

const assertMasterListItemsExist = async (masterListIds, transaction) => {
  const ids = [...new Set(masterListIds)];
  if (!ids.length) return;
  const found = await MasterList.findAll({ where: { id: ids }, attributes: ["id"], transaction });
  if (found.length !== ids.length) {
    const foundIds = new Set(found.map((row) => row.id));
    const missing = ids.filter((id) => !foundIds.has(id));
    throw httpError(400, `Master list item(s) ${missing.join(", ")} do not exist.`);
  }
};

// scope ROOM:  targets from loadTowerRooms, rows matched by roomId
// scope FLOOR: targets from loadTowerFloors, rows matched by floorId
// plans: [{ target, mode: REPLACE | SET | ADD, items: [{ masterListId, quantity }] }]
//   REPLACE: the room / floor gets exactly these items
//   SET:     sets the quantity of these items (0 removes the item), other items stay
//   ADD:     adds to the current quantity, other items stay
// Only changes the room item rows; the caller runs rebuildSummary() afterwards.
const applyItemPlans = async (estimation, scope, plans, transaction) => {
  await assertMasterListItemsExist(
    plans.flatMap((plan) => plan.items.map((item) => Number(item.masterListId))),
    transaction
  );

  const keyField = scope === "FLOOR" ? "floorId" : "roomId";
  const keys = plans.map((plan) => plan.target.key);
  const existing = keys.length
    ? await ProspectEstimationRoomItem.findAll({
      where: { estimationId: estimation.id, scope, [keyField]: keys },
      transaction,
    })
    : [];
  const existingByTarget = new Map();
  existing.forEach((row) => {
    const key = row[keyField];
    if (!existingByTarget.has(key)) existingByTarget.set(key, new Map());
    existingByTarget.get(key).set(row.masterListId, row);
  });

  const removeIds = [];
  const updates = [];
  const creates = [];

  for (const { target, mode, items } of plans) {
    const current = existingByTarget.get(target.key) || new Map();
    const desired = new Map();
    if (mode !== "REPLACE") {
      current.forEach((row, masterListId) => desired.set(masterListId, Number(row.quantity)));
    }

    for (const item of items) {
      const masterListId = Number(item.masterListId);
      const quantity = round2(item.quantity);
      if (mode === "ADD") desired.set(masterListId, round2((desired.get(masterListId) || 0) + quantity));
      else desired.set(masterListId, quantity);
    }

    for (const [masterListId, quantity] of desired) {
      if (quantity > MAX_QUANTITY) {
        throw httpError(400, `Quantity in ${target.label} would be more than ${MAX_QUANTITY}.`);
      }
      const row = current.get(masterListId);
      if (quantity <= 0) {
        if (row) removeIds.push(row.id);
      } else if (!row) {
        creates.push({
          estimationId: estimation.id,
          masterListId,
          scope,
          floorId: target.floorId,
          unitId: target.unitId,
          roomId: target.roomId,
          floorLabel: target.floorLabel,
          unitNo: target.unitNo,
          roomName: target.roomName,
          quantity,
        });
      } else if (Number(row.quantity) !== quantity) {
        updates.push([row, quantity]);
      }
    }
    current.forEach((row, masterListId) => {
      if (!desired.has(masterListId)) removeIds.push(row.id);
    });
  }

  if (removeIds.length) {
    await ProspectEstimationRoomItem.destroy({ where: { id: removeIds }, transaction });
  }
  for (const [row, quantity] of updates) {
    await row.update({ quantity }, { transaction });
  }
  if (creates.length) {
    await ProspectEstimationRoomItem.bulkCreate(creates, { transaction });
  }

  return { roomsChanged: plans.length, added: creates.length, updated: updates.length, removed: removeIds.length };
};

const assertNoDuplicateItems = (items, label) => {
  const ids = items.map((item) => Number(item.masterListId));
  const dup = ids.find((id, index) => ids.indexOf(id) !== index);
  if (dup) throw httpError(400, `Master list item ${dup} is listed twice for ${label}. Use one row with the total quantity.`);
};

// rooms: [{ roomId, items: [{ masterListId, quantity }] }]
//   REPLACE: each listed room gets exactly these items
//   SET:     only the listed items change (new item added, quantity changed, 0 removes it)
const applyRoomsPayload = async (estimation, rooms, transaction, mode = "REPLACE") => {
  const roomIds = rooms.map((room) => Number(room.roomId));
  const duplicate = roomIds.find((id, index) => roomIds.indexOf(id) !== index);
  if (duplicate) throw httpError(400, `Room ${duplicate} is listed more than once.`);

  const towerRooms = await loadTowerRooms(estimation.towerId, { roomIds }, transaction);
  const missing = roomIds.filter((id) => !towerRooms.has(id));
  if (missing.length) {
    throw httpError(400, `Room(s) ${missing.join(", ")} are not rooms of a live flat in this tower.`);
  }

  const plans = rooms.map((room) => {
    assertNoDuplicateItems(room.items, `room ${room.roomId}`);
    return { target: towerRooms.get(Number(room.roomId)), mode, items: room.items };
  });

  return applyItemPlans(estimation, "ROOM", plans, transaction);
};

// floors: [{ floorId, items: [{ masterListId, quantity }] }] — floor-level items (not in any room),
// e.g. basement / podium / ground. Mode as in applyRoomsPayload (REPLACE: items: [] clears the floor).
// Room items on the same floor are not touched.
const applyFloorsPayload = async (estimation, floors, transaction, mode = "REPLACE") => {
  const floorIds = floors.map((floor) => Number(floor.floorId));
  const duplicate = floorIds.find((id, index) => floorIds.indexOf(id) !== index);
  if (duplicate) throw httpError(400, `Floor ${duplicate} is listed more than once.`);

  const towerFloors = await loadTowerFloors(estimation.towerId, floorIds, transaction);
  const missing = floorIds.filter((id) => !towerFloors.has(id));
  if (missing.length) {
    throw httpError(400, `Floor(s) ${missing.join(", ")} are not floors of this tower.`);
  }

  const plans = floors.map((floor) => {
    assertNoDuplicateItems(floor.items, `floor ${floor.floorId}`);
    return { target: towerFloors.get(Number(floor.floorId)), mode, items: floor.items };
  });

  return applyItemPlans(estimation, "FLOOR", plans, transaction);
};

// Saves room and floor items, then rebuilds the item summary and totals once.
const applyPlacements = async (estimation, { rooms = [], floors = [] }, transaction, mode = "REPLACE") => {
  if (!rooms.length && !floors.length) return;
  if (rooms.length) await applyRoomsPayload(estimation, rooms, transaction, mode);
  if (floors.length) await applyFloorsPayload(estimation, floors, transaction, mode);
  await rebuildSummary(estimation, transaction);
};

// prices: [{ estimationItemId | masterListId, unitPrice?, gstRate?, labourInstallationCharge?, labourInstallationGstPercent? }]
// masterListId works for items added in the same request and stays the same across versions.
// labourInstallationCharge (per unit) and labourInstallationGstPercent: ITEM rows only.
// Amounts are worked out by recalculateTotals().
const applyPrices = async (estimation, prices, mapItemId, transaction) => {
  const lines = await ProspectEstimationItem.findAll({
    where: { estimationId: estimation.id },
    transaction,
  });
  const byId = new Map(lines.map((line) => [line.id, line]));
  const byMaster = new Map(
    lines.filter((line) => line.lineType === "ITEM").map((line) => [line.masterListId, line])
  );

  const changed = new Set();
  for (const price of prices) {
    let line;
    if (price.estimationItemId !== undefined) {
      line = byId.get(mapItemId(price.estimationItemId));
      if (!line) throw httpError(400, `Estimation item ${price.estimationItemId} is not part of this estimation.`);
    } else {
      line = byMaster.get(Number(price.masterListId));
      if (!line) {
        throw httpError(400, `Master list item ${price.masterListId} is not assigned to any room in this estimation.`);
      }
    }
    if (price.unitPrice !== undefined) line.unitPrice = round2(price.unitPrice);
    if (price.gstRate !== undefined) line.gstRate = round2(price.gstRate);
    if (price.labourInstallationCharge !== undefined) {
      if (line.lineType !== "ITEM") {
        throw httpError(400, `Labour & installation charge can only be set for master list items, not for "${line.name}".`);
      }
      line.labourInstallationCharge = round2(price.labourInstallationCharge);
    }
    if (price.labourInstallationGstPercent !== undefined) {
      if (line.lineType !== "ITEM") {
        throw httpError(400, `Labour & installation GST can only be set for master list items, not for "${line.name}".`);
      }
      line.labourInstallationGstPercent = round2(price.labourInstallationGstPercent);
    }
    changed.add(line);
  }
  for (const line of changed) await line.save({ transaction });
};

// charges: [{ name, quantity?, unitPrice, gstRate?, unit?, remarks? }]
const createCharges = (estimation, charges, transaction) =>
  ProspectEstimationItem.bulkCreate(
    charges.map((charge) => ({
      estimationId: estimation.id,
      lineType: "OTHER_CHARGE",
      masterListId: null,
      name: charge.name.trim(),
      unit: charge.unit ? charge.unit.trim() : "Nos",
      quantity: round2(charge.quantity ?? 1),
      unitPrice: round2(charge.unitPrice),
      gstRate: round2(charge.gstRate ?? 0),
      remarks: charge.remarks ? charge.remarks.trim() : null,
    })),
    { transaction }
  );

/* ------------------------------------------------------------------ */
/* Public operations                                                   */
/* ------------------------------------------------------------------ */

// One call: creates V1 (DRAFT), saves the room and floor items and builds prospect_estimation_items
// (one row per master list item, price 0). Optional charges are added too.
exports.createEstimation = ({ prospectProjectId, towerId, remarks, rooms = [], floors = [], charges = [] }, userId) =>
  sequelize.transaction(async (transaction) => {
    const project = await ProspectProject.findByPk(prospectProjectId, {
      attributes: ["id", "prospectId"],
      transaction,
    });
    if (!project) throw httpError(404, "Prospect project not found.");
    await assertProspectNotConverted(project.prospectId, transaction, towerId);

    const tower = await ProspectTower.findOne({
      where: { id: towerId, prospectProjectId },
      attributes: ["id", "towerName"],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!tower) throw httpError(404, "Tower not found in this prospect project.");

    const latest = await findLatestVersion(towerId, transaction);
    if (latest) {
      throw httpError(409, `Tower ${tower.towerName} already has an estimation (${latest.estimationCode}). Edit it instead.`);
    }

    const estimation = await ProspectEstimation.create(
      {
        prospectId: project.prospectId,
        prospectProjectId,
        towerId,
        estimationCode: estimationCodeFor(prospectProjectId, towerId, 1),
        version: 1,
        status: "DRAFT",
        remarks: remarks || `Estimation for ${tower.towerName}`,
        createdBy: userId,
      },
      { transaction }
    );

    await applyPlacements(estimation, { rooms, floors }, transaction);
    if (charges.length) await createCharges(estimation, charges, transaction);
    await recalculateTotals(estimation, transaction);

    await markProspectInProgress(project.prospectId, transaction);
    await logEstimation(estimation, ACTIVITY_ACTIONS.ESTIMATION_CREATED, "created", userId, transaction);
    return estimation.id;
  });

// One update call: { rooms?, floors?, prices?, charges? } saved together.
// DRAFT is changed in place; SENT / REJECTED gets one new version for the whole request.
// rooms / floors only change the items listed (SET): a new master list item is added, an existing
// one gets the new quantity, quantity 0 removes it. Items not listed stay as they are.
// Order: rooms / floors first (quantities -> totals), then prices (so items added here can be
// priced by masterListId), then new charges. Prices already set are kept when quantities change.
exports.updateEstimation = (estimationId, { rooms = [], floors = [], prices = [], charges = [] }, userId) =>
  editEstimation(estimationId, userId, async ({ estimation, mapItemId, transaction }) => {
    await applyPlacements(estimation, { rooms, floors }, transaction, "SET");
    if (prices.length) await applyPrices(estimation, prices, mapItemId, transaction);
    if (charges.length) await createCharges(estimation, charges, transaction);
    await recalculateTotals(estimation, transaction);
  });

// rooms: [{ roomId, items: [{ masterListId, quantity }] }] — each room gets exactly these items
exports.saveRoomItems = (estimationId, rooms, userId) =>
  editEstimation(estimationId, userId, async ({ estimation, transaction }) => {
    await applyPlacements(estimation, { rooms }, transaction);
  });

// floors: [{ floorId, items: [{ masterListId, quantity }] }] — each floor gets exactly these floor-level items
exports.saveFloorItems = (estimationId, floors, userId) =>
  editEstimation(estimationId, userId, async ({ estimation, transaction }) => {
    await applyPlacements(estimation, { floors }, transaction);
  });

// Applies the same items to every matching room of the tower.
exports.bulkAssign = (estimationId, { mode = "ADD", floorIds, unitIds, unitTypeIds, roomTypeIds, items }, userId) => {
  let summary;
  return editEstimation(estimationId, userId, async ({ estimation, transaction }) => {
    const ids = items.map((item) => Number(item.masterListId));
    const dup = ids.find((id, index) => ids.indexOf(id) !== index);
    if (dup) throw httpError(400, `Master list item ${dup} is listed twice. Use one row with the quantity.`);
    if (mode !== "SET" && items.some((item) => Number(item.quantity) <= 0)) {
      throw httpError(400, "Quantity must be greater than 0. Use mode SET with quantity 0 to remove an item.");
    }

    const towerRooms = await loadTowerRooms(
      estimation.towerId,
      { floorIds, unitIds, unitTypeIds, roomTypeIds },
      transaction
    );
    if (!towerRooms.size) throw httpError(400, "No rooms in this tower match the selected filters.");

    const plans = [...towerRooms.values()].map((target) => ({ target, mode, items }));
    summary = await applyItemPlans(estimation, "ROOM", plans, transaction);
    await rebuildSummary(estimation, transaction);
  }).then((result) => ({ ...result, summary }));
};

// prices: [{ estimationItemId | masterListId, unitPrice?, gstRate? }]
exports.updatePrices = (estimationId, prices, userId) =>
  editEstimation(estimationId, userId, async ({ estimation, mapItemId, transaction }) => {
    await applyPrices(estimation, prices, mapItemId, transaction);
    await recalculateTotals(estimation, transaction);
  });

// charges: [{ name, quantity?, unitPrice, gstRate?, remarks? }]
exports.addCharges = (estimationId, charges, userId) =>
  editEstimation(estimationId, userId, async ({ estimation, transaction }) => {
    await createCharges(estimation, charges, transaction);
    await recalculateTotals(estimation, transaction);
  });

const findCharge = async (estimationId, chargeId, transaction) => {
  const charge = await ProspectEstimationItem.findOne({
    where: { id: chargeId, estimationId, lineType: "OTHER_CHARGE" },
    transaction,
  });
  if (!charge) throw httpError(404, "Other charge not found in this estimation.");
  return charge;
};

exports.updateCharge = (estimationId, chargeId, data, userId) =>
  editEstimation(estimationId, userId, async ({ estimation, mapItemId, transaction }) => {
    const charge = await findCharge(estimation.id, mapItemId(chargeId), transaction);
    if (data.name !== undefined) charge.name = data.name.trim();
    if (data.unit !== undefined) charge.unit = data.unit ? data.unit.trim() : "Nos";
    if (data.quantity !== undefined) charge.quantity = round2(data.quantity);
    if (data.unitPrice !== undefined) charge.unitPrice = round2(data.unitPrice);
    if (data.gstRate !== undefined) charge.gstRate = round2(data.gstRate);
    if (data.remarks !== undefined) charge.remarks = data.remarks ? data.remarks.trim() : null;
    await charge.save({ transaction });
    await recalculateTotals(estimation, transaction);
  });

exports.deleteCharge = (estimationId, chargeId, userId) =>
  editEstimation(estimationId, userId, async ({ estimation, mapItemId, transaction }) => {
    const charge = await findCharge(estimation.id, mapItemId(chargeId), transaction);
    await charge.destroy({ transaction });
    await recalculateTotals(estimation, transaction);
  });

/* ------------------------------------------------------------------ */
/* Status changes                                                      */
/* ------------------------------------------------------------------ */

const loadLatestForStatusChange = async (estimationId, expectedStatus, transaction) => {
  const estimation = await ProspectEstimation.findByPk(estimationId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!estimation) throw httpError(404, "Estimation not found.");
  if (estimation.status !== expectedStatus) {
    throw httpError(409, `${estimation.estimationCode} is ${estimation.status}. Only a ${expectedStatus} estimation can do this.`);
  }
  const latest = await findLatestVersion(estimation.towerId, transaction);
  if (latest.id !== estimation.id) {
    throw httpError(409, `${estimation.estimationCode} is not the latest version.`);
  }
  return estimation;
};

exports.sendEstimation = (estimationId, userId) =>
  sequelize.transaction(async (transaction) => {
    const estimation = await loadLatestForStatusChange(estimationId, "DRAFT", transaction);
    await assertProspectNotConverted(estimation.prospectId, transaction, estimation.towerId);

    const lines = await ProspectEstimationItem.findAll({
      where: { estimationId: estimation.id },
      attributes: ["lineType", "name", "unitPrice"],
      transaction,
    });
    if (!lines.some((line) => line.lineType === "ITEM")) {
      throw httpError(400, "Assign at least one item to a room before sending the estimation.");
    }
    const unpriced = lines.filter((line) => line.lineType === "ITEM" && Number(line.unitPrice) <= 0);
    if (unpriced.length) {
      const names = unpriced.slice(0, 5).map((line) => line.name).join(", ");
      throw httpError(400, `Set a price for ${unpriced.length} item(s) before sending: ${names}${unpriced.length > 5 ? " ..." : ""}.`);
    }

    await estimation.update({ status: "SENT", sentAt: new Date(), sentBy: userId }, { transaction });
    await logEstimation(estimation, ACTIVITY_ACTIONS.ESTIMATION_SENT, "sent for approval", userId, transaction, {
      grandTotal: Number(estimation.grandTotal),
    });
    return estimation.id;
  });

exports.approveEstimation = (estimationId, userId) =>
  sequelize.transaction(async (transaction) => {
    const estimation = await loadLatestForStatusChange(estimationId, "SENT", transaction);
    await estimation.update({ status: "APPROVED", approvedAt: new Date(), approvedBy: userId }, { transaction });
    await logEstimation(estimation, ACTIVITY_ACTIONS.ESTIMATION_APPROVED, "approved", userId, transaction, {
      grandTotal: Number(estimation.grandTotal),
    });
    return estimation.id;
  });

exports.rejectEstimation = (estimationId, reason, userId) =>
  sequelize.transaction(async (transaction) => {
    const estimation = await loadLatestForStatusChange(estimationId, "SENT", transaction);
    await estimation.update(
      { status: "REJECTED", rejectedAt: new Date(), rejectedBy: userId, rejectedReason: reason || null },
      { transaction }
    );
    await logEstimation(estimation, ACTIVITY_ACTIONS.ESTIMATION_REJECTED, reason ? `rejected: ${reason}` : "rejected", userId, transaction, {
      reason: reason || null,
    });
    return estimation.id;
  });

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

const USER_ATTRIBUTES = ["id", "name", "email"];

const MASTER_LIST_ATTRIBUTES = [
  "id", "itemCode", "productName", "brand", "modelNumber", "hsnCode",
  "productCategory", "itemGroup", "itemType", "unit", "gstRate",
  "labourAndInstallationCharges", "gstForLabourAndInstallationCharges",
];
const withMasterListItem = { association: "masterListItem", attributes: MASTER_LIST_ATTRIBUTES };

// Current layout of the tower: every floor (basement ... terrace) -> live flats -> rooms.
// A room on the upper level of a duplex is shown under that level's floor.
// Returns the tree plus lookups to attach estimation items to floors and rooms.
const loadTowerLayout = async (towerId) => {
  const [floors, units] = await Promise.all([
    ProspectTowerFloor.findAll({
      where: { towerId },
      attributes: ["id", "floorNo", "floorLabel", "floorType", "floorTypeId", "floorZone", "entryMode", "remarks"],
      order: [["floorNo", "ASC"]],
    }),
    ProspectUnit.findAll({
      where: { towerId, status: LIVE_UNIT_STATUSES },
      attributes: ["id", "floorId", "unitTypeId", "unitNo", "positionNo", "positionSpan", "status"],
      include: [
        { association: "unitType", attributes: ["id", "code", "name", "category", "isCommonArea"], required: false },
        { association: "levels", attributes: ["floorId", "levelNo"], required: false },
        {
          association: "rooms",
          attributes: ["id", "roomTypeId", "name", "levelNo", "sortOrder"],
          required: false,
          include: [{ association: "roomType", attributes: ["id", "name"], required: false }],
        },
      ],
      order: [["positionNo", "ASC"], ["unitNo", "ASC"]],
    }),
  ]);

  const floorNodes = new Map(floors.map((floor) => [floor.id, { ...floor.toJSON(), floorItems: [], units: [] }]));
  const roomNodes = new Map();

  const unitNode = (unit, levelNo) => ({
    id: unit.id,
    unitNo: unit.unitNo,
    unitTypeId: unit.unitTypeId,
    unitType: unit.unitType ? unit.unitType.toJSON() : null,
    positionNo: unit.positionNo,
    positionSpan: unit.positionSpan,
    status: unit.status,
    levelNo,
    rooms: [],
  });

  for (const unit of units) {
    const nodeByFloor = new Map();
    const rooms = [...(unit.rooms || [])].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    for (const room of rooms) {
      const level = room.levelNo > 1 ? (unit.levels || []).find((l) => l.levelNo === room.levelNo) : null;
      const floorId = level ? level.floorId : unit.floorId;
      const floor = floorNodes.get(floorId);
      if (!floor) continue;
      if (!nodeByFloor.has(floorId)) {
        const node = unitNode(unit, level ? room.levelNo : 1);
        nodeByFloor.set(floorId, node);
        floor.units.push(node);
      }
      const roomNode = {
        id: room.id,
        name: room.name,
        roomTypeId: room.roomTypeId,
        roomType: room.roomType?.name ?? null,
        levelNo: room.levelNo,
        items: [],
      };
      nodeByFloor.get(floorId).rooms.push(roomNode);
      roomNodes.set(room.id, roomNode);
    }
    // flat without rooms: still shown on its entry floor
    if (!nodeByFloor.size && floorNodes.has(unit.floorId)) {
      floorNodes.get(unit.floorId).units.push(unitNode(unit, 1));
    }
  }

  return { floors: [...floorNodes.values()], floorNodes, roomNodes };
};

// Full view of one estimation version (any version) in the tower layout:
//   estimation: header (+ prospect, project, users, previousVersion, isLatest)
//               tower -> towerFloors -> floorItems / units (flat + unit type) -> rooms -> items (master list details)
//               items (summary with prices, labour) + otherCharges + removedPlacements
//   previousEstimations: older versions of the same tower, prospect_estimations rows only
// The layout is the tower's current layout; items whose room / floor no longer exists are in removedPlacements.
const buildEstimationView = async (estimationId) => {
  const estimation = await ProspectEstimation.findByPk(estimationId, {
    include: [
      { association: "prospect", attributes: ["id", "prospectCode", "companyName", "builderProjectName", "status"] },
      { association: "prospectProject", attributes: ["id", "projectName", "projectLocation"] },
      { association: "creator", attributes: USER_ATTRIBUTES },
      { association: "sender", attributes: USER_ATTRIBUTES },
      { association: "approver", attributes: USER_ATTRIBUTES },
      { association: "rejecter", attributes: USER_ATTRIBUTES },
      { association: "previousVersion", attributes: ["id", "estimationCode", "version", "status"] },
    ],
  });
  if (!estimation) throw httpError(404, "Estimation not found.");

  const [tower, latestVersion, older, layout, placements, lines] = await Promise.all([
    ProspectTower.findByPk(estimation.towerId),
    ProspectEstimation.max("version", { where: { towerId: estimation.towerId } }),
    ProspectEstimation.findAll({
      where: { towerId: estimation.towerId, version: { [Op.lt]: estimation.version } },
      order: [["version", "DESC"]],
    }),
    loadTowerLayout(estimation.towerId),
    ProspectEstimationRoomItem.findAll({
      where: { estimationId: estimation.id },
      include: [withMasterListItem],
      order: [["id", "ASC"]],
    }),
    ProspectEstimationItem.findAll({
      where: { estimationId: estimation.id },
      include: [withMasterListItem],
      order: [["lineType", "ASC"], ["name", "ASC"], ["id", "ASC"]],
    }),
  ]);

  // Rows whose room / floor is no longer in the layout (deleted, or the flat was merged / cancelled)
  // are listed separately with their copied names; they still count in the totals.
  const removedPlacements = [];
  for (const row of placements) {
    const entry = {
      id: row.id,
      masterListId: row.masterListId,
      quantity: row.quantity,
      masterListItem: row.masterListItem,
    };
    const node = row.scope === "FLOOR"
      ? layout.floorNodes.get(row.floorId)?.floorItems
      : layout.roomNodes.get(row.roomId)?.items;
    if (node) {
      node.push(entry);
    } else {
      removedPlacements.push({
        ...entry,
        scope: row.scope,
        floorId: row.floorId,
        unitId: row.unitId,
        roomId: row.roomId,
        floorLabel: row.floorLabel,
        unitNo: row.unitNo,
        roomName: row.roomName,
      });
    }
  }

  // counts for the tower view headers ("5 units", "3 rooms", items assigned)
  const itemQuantity = (list) => round2(list.reduce((sum, item) => sum + Number(item.quantity), 0));
  for (const floor of layout.floors) {
    for (const unit of floor.units) {
      unit.roomCount = unit.rooms.length;
      unit.assignedQuantity = itemQuantity(unit.rooms.flatMap((room) => room.items));
    }
    floor.unitCount = floor.units.length;
    floor.assignedQuantity = round2(
      itemQuantity(floor.floorItems) + floor.units.reduce((sum, unit) => sum + unit.assignedQuantity, 0)
    );
  }

  return {
    estimation: {
      ...estimation.toJSON(),
      isLatest: estimation.version === latestVersion,
      editable: estimation.status === "DRAFT",
      editCreatesNewVersion: NEEDS_NEW_VERSION.includes(estimation.status),
      tower: { ...(tower ? tower.toJSON() : { id: estimation.towerId }), towerFloors: layout.floors },
      items: lines.filter((line) => line.lineType === "ITEM"),
      otherCharges: lines.filter((line) => line.lineType === "OTHER_CHARGE"),
      removedPlacements,
    },
    previousEstimations: older.map((row) => row.toJSON()),
  };
};

// GET /estimation/getById/:id (any version) — also returned after every create / edit / status change
exports.getEstimationDetails = (estimationId) => buildEstimationView(estimationId);

// GET /estimation/:id/items — only prospect_estimation_items of one estimation (light, no tower layout):
// ITEM rows with quantity, price, GST, labour & installation + master list details, other charges and totals.
exports.getEstimationItems = async (estimationId) => {
  const estimation = await ProspectEstimation.findByPk(estimationId, {
    attributes: [
      "id", "prospectId", "prospectProjectId", "towerId", "estimationCode", "version", "status",
      "subTotal", "gstTotal", "labourTotal", "grandTotal", "remarks", "createdAt", "updatedAt",
    ],
    include: [{ association: "tower", attributes: ["id", "towerName"] }],
  });
  if (!estimation) throw httpError(404, "Estimation not found.");

  const lines = await ProspectEstimationItem.findAll({
    where: { estimationId: estimation.id },
    include: [withMasterListItem],
    order: [["lineType", "ASC"], ["name", "ASC"], ["id", "ASC"]],
  });

  const items = lines
    .filter((line) => line.lineType === "ITEM")
    .map((line) => {
      const data = line.toJSON();
      // current master list name (name on the row is the copy taken when the item was added)
      return { ...data, masterListName: data.masterListItem?.productName ?? data.name };
    });

  return {
    estimation: {
      ...estimation.toJSON(),
      editable: estimation.status === "DRAFT",
      editCreatesNewVersion: NEEDS_NEW_VERSION.includes(estimation.status),
    },
    items,
    otherCharges: lines.filter((line) => line.lineType === "OTHER_CHARGE"),
    summary: {
      itemCount: items.length,
      totalQuantity: round2(items.reduce((sum, item) => sum + Number(item.quantity), 0)),
      unpricedItems: items.filter((item) => Number(item.unitPrice) <= 0).length,
    },
  };
};

// GET /estimation/tower/:towerId/latest
exports.getLatestEstimationWithLayout = async (towerId) => {
  const tower = await ProspectTower.findByPk(towerId, { attributes: ["id"] });
  if (!tower) throw httpError(404, "Tower not found.");
  const latest = await ProspectEstimation.findOne({
    where: { towerId },
    attributes: ["id"],
    order: [["version", "DESC"]],
  });
  if (!latest) throw httpError(404, "No estimation found for this tower.");
  return buildEstimationView(latest.id);
};

// Master list quantities of a prospect project, tower-wise, from prospect_estimation_items
// (latest version of each tower's estimation), plus project totals per master list item.
exports.getProjectItemQuantities = async (prospectProjectId) => {
  const project = await ProspectProject.findByPk(prospectProjectId, {
    attributes: ["id", "prospectId", "projectName", "projectLocation", "status"],
  });
  if (!project) throw httpError(404, "Prospect project not found.");

  const [towers, estimations] = await Promise.all([
    ProspectTower.findAll({ where: { prospectProjectId }, order: [["towerName", "ASC"]] }),
    ProspectEstimation.findAll({
      where: { prospectProjectId },
      attributes: [
        "id", "towerId", "estimationCode", "version", "status",
        "subTotal", "labourTotal", "gstTotal", "grandTotal", "createdAt", "updatedAt",
      ],
      order: [["towerId", "ASC"], ["version", "DESC"]],
    }),
  ]);

  const latestByTower = new Map();
  estimations.forEach((row) => {
    if (!latestByTower.has(row.towerId)) latestByTower.set(row.towerId, row);
  });
  const latestIds = [...latestByTower.values()].map((row) => row.id);

  const lines = latestIds.length
    ? await ProspectEstimationItem.findAll({
      where: { estimationId: latestIds },
      include: [withMasterListItem],
      order: [["lineType", "ASC"], ["name", "ASC"], ["id", "ASC"]],
    })
    : [];
  const linesByEstimation = new Map();
  lines.forEach((line) => {
    if (!linesByEstimation.has(line.estimationId)) linesByEstimation.set(line.estimationId, []);
    linesByEstimation.get(line.estimationId).push(line);
  });

  const totals = new Map();
  const towerRows = towers.map((tower) => {
    const estimation = latestByTower.get(tower.id) || null;
    const towerLines = estimation ? linesByEstimation.get(estimation.id) || [] : [];
    const items = towerLines.filter((line) => line.lineType === "ITEM");

    for (const line of items) {
      if (!totals.has(line.masterListId)) {
        totals.set(line.masterListId, {
          masterListId: line.masterListId,
          masterListItem: line.masterListItem,
          totalQuantity: 0,
          totalLabourInstallationAmount: 0,
          towers: [],
        });
      }
      const total = totals.get(line.masterListId);
      total.totalQuantity = round2(total.totalQuantity + Number(line.quantity));
      total.totalLabourInstallationAmount = round2(
        total.totalLabourInstallationAmount + Number(line.labourInstallationAmount)
      );
      total.towers.push({
        towerId: tower.id,
        towerName: tower.towerName,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        labourInstallationCharge: line.labourInstallationCharge,
        labourInstallationAmount: line.labourInstallationAmount,
        labourInstallationGstPercent: line.labourInstallationGstPercent,
        labourInstallationGstAmount: line.labourInstallationGstAmount,
      });
    }

    return {
      tower: tower.toJSON(),
      estimation,
      items,
      otherCharges: towerLines.filter((line) => line.lineType === "OTHER_CHARGE"),
    };
  });

  const masterListTotals = [...totals.values()].sort((a, b) =>
    String(a.masterListItem?.productName ?? "").localeCompare(String(b.masterListItem?.productName ?? ""))
  );

  return { prospectProject: project.toJSON(), towers: towerRows, masterListTotals };
};

// true when the row is the highest version of its tower
const IS_LATEST_SQL =
  "(`ProspectEstimation`.`version` = (SELECT MAX(`x`.`version`) FROM `prospect_estimations` AS `x` WHERE `x`.`towerId` = `ProspectEstimation`.`towerId`))";

// All estimations (header rows), newest first.
// filters: { latest, prospectId, prospectProjectId, towerId, status: [] }
//   latest = true  -> only the latest version of each tower
//   latest = false -> every version (each row has isLatest)
// paging: { page, limit, offset, isAll, searchTerm } from validateQueryParams
exports.listEstimations = async (filters, paging) => {
  const where = {};
  const and = [];
  if (filters.prospectId) where.prospectId = filters.prospectId;
  if (filters.prospectProjectId) where.prospectProjectId = filters.prospectProjectId;
  if (filters.towerId) where.towerId = filters.towerId;
  if (filters.status?.length) where.status = filters.status;
  if (filters.latest) and.push(sequelize.literal(IS_LATEST_SQL));

  if (paging.searchTerm) {
    const like = `%${paging.searchTerm}%`;
    and.push({
      [Op.or]: [
        { estimationCode: { [Op.like]: like } },
        { "$tower.towerName$": { [Op.like]: like } },
        { "$prospectProject.projectName$": { [Op.like]: like } },
        { "$prospect.companyName$": { [Op.like]: like } },
        { "$prospect.prospectCode$": { [Op.like]: like } },
      ],
    });
  }
  if (and.length) where[Op.and] = and;

  const queryOptions = {
    where,
    attributes: {
      include: [[sequelize.literal(IS_LATEST_SQL), "isLatest"]],
    },
    include: [
      { association: "prospect", attributes: ["id", "prospectCode", "companyName", "builderProjectName", "status"] },
      { association: "prospectProject", attributes: ["id", "projectName", "projectLocation"] },
      { association: "tower", attributes: ["id", "towerName"] },
      { association: "creator", attributes: USER_ATTRIBUTES },
    ],
    order: [["createdAt", "DESC"], ["id", "DESC"]],
  };
  if (!paging.isAll) {
    queryOptions.limit = paging.limit;
    queryOptions.offset = paging.offset;
  }

  const { rows, count } = await ProspectEstimation.findAndCountAll(queryOptions);
  return {
    rows: rows.map((row) => {
      const data = row.toJSON();
      return {
        ...data,
        isLatest: Boolean(Number(data.isLatest)),
        editable: data.status === "DRAFT",
      };
    }),
    count,
  };
};

exports.listVersions = async (towerId) => {
  const tower = await ProspectTower.findByPk(towerId, { attributes: ["id", "towerName", "prospectProjectId"] });
  if (!tower) throw httpError(404, "Tower not found.");

  const versions = await ProspectEstimation.findAll({
    where: { towerId },
    attributes: [
      "id", "estimationCode", "version", "status", "copiedFromEstimationId",
      "subTotal", "labourTotal", "gstTotal", "grandTotal",
      "sentAt", "approvedAt", "rejectedAt", "rejectedReason", "createdAt", "updatedAt",
    ],
    include: [{ association: "creator", attributes: USER_ATTRIBUTES }],
    order: [["version", "DESC"]],
  });
  return { tower: tower.toJSON(), versions };
};

exports.httpError = httpError;
