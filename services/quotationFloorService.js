// Floor-wise quotations.
//
// A quotation covers some floors of its tower (quotation_floors). No rows = every floor of the
// tower: quotations made before floor selection, and quotations for which every floor was picked.
//
// A floor can be in only one quotation that is still open (DRAFT / SENT) or ACCEPTED, so a tower
// can be quoted in parts (floors 1-6 now, 7-10 later) and each accepted part becomes its own
// project. Revisions of one quotation (same quotationNo) share their floors and don't block
// each other.

const { Op } = require("sequelize");
const {
  Quotation,
  QuotationFloor,
  ProspectTowerFloor,
  ProspectEstimation,
  ProspectEstimationItem,
  ProspectEstimationRoomItem,
} = require("../models");

// statuses whose floors no other quotation can take
const FLOOR_HOLDING_STATUSES = ["DRAFT", "SENT", "ACCEPTED"];

class FloorError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

// "B1, G, 1, 2"; long lists are shortened: "1, 2, 3, 4, 5, 6 … (+4 more)"
const floorListText = (labels, max = 12) => {
  const list = labels.filter(Boolean);
  if (list.length <= max) return list.join(", ");
  return `${list.slice(0, max).join(", ")} … (+${list.length - max} more)`;
};

// Floors of a tower, bottom to top
const towerFloors = (towerId, transaction) =>
  ProspectTowerFloor.findAll({
    where: { towerId },
    attributes: ["id", "towerId", "floorNo", "floorLabel", "floorZone"],
    order: [["floorNo", "ASC"], ["id", "ASC"]],
    transaction,
  });

// Selected floor ids -> the selection. Empty / undefined = every floor.
// { allFloors, floorIds: ids covered (every floor id when allFloors), floors: rows to store ([] when allFloors) }
const resolveFloorSelection = async (towerId, floorIds, transaction) => {
  const floors = await towerFloors(towerId, transaction);
  const allIds = floors.map((floor) => floor.id);
  const wanted = [...new Set((Array.isArray(floorIds) ? floorIds : []).map(Number))];

  if (!wanted.length) return { allFloors: true, floorIds: allIds, floors: [] };

  const byId = new Map(floors.map((floor) => [floor.id, floor]));
  const unknown = wanted.filter((id) => !byId.has(id));
  if (unknown.length) {
    throw new FloorError(400, `Floor(s) ${unknown.join(", ")} don't belong to this tower.`);
  }

  if (wanted.length === allIds.length) return { allFloors: true, floorIds: allIds, floors: [] };

  const chosen = floors.filter((floor) => wanted.includes(floor.id));
  return { allFloors: false, floorIds: chosen.map((floor) => floor.id), floors: chosen };
};

// The floors a saved quotation covers (its rows, or every floor of the tower when it has none)
const currentFloorSelection = async (quotation, transaction) => {
  const rows = await QuotationFloor.findAll({
    where: { quotationId: quotation.id, floorId: { [Op.ne]: null } },
    attributes: ["floorId"],
    transaction,
  });
  return resolveFloorSelection(quotation.towerId, rows.map((row) => row.floorId), transaction);
};

const sameFloors = (a, b) =>
  a.allFloors === b.allFloors &&
  a.floorIds.length === b.floorIds.length &&
  a.floorIds.every((id) => b.floorIds.includes(id));

// quotationId -> { allFloors, floorIds } for the given quotations of one tower
const coverageOf = async (quotations, allFloorIds, transaction) => {
  const ids = quotations.map((quotation) => quotation.id);
  const rows = ids.length
    ? await QuotationFloor.findAll({
      where: { quotationId: { [Op.in]: ids }, floorId: { [Op.ne]: null } },
      attributes: ["quotationId", "floorId"],
      transaction,
    })
    : [];
  const floorIdsByQuotation = new Map();
  rows.forEach((row) => {
    if (!floorIdsByQuotation.has(row.quotationId)) floorIdsByQuotation.set(row.quotationId, []);
    floorIdsByQuotation.get(row.quotationId).push(row.floorId);
  });
  return new Map(
    quotations.map((quotation) => {
      const floorIds = floorIdsByQuotation.get(quotation.id);
      return [quotation.id, floorIds ? { allFloors: false, floorIds } : { allFloors: true, floorIds: allFloorIds }];
    })
  );
};

const overlap = (a, b) => {
  if (a.allFloors && b.allFloors) return true;
  return a.floorIds.filter((id) => b.floorIds.includes(id));
};

// Open / accepted quotations of the tower and the floors each one holds.
// exceptQuotationNo: leave out the revisions of this quotation.
const floorHolders = async (towerId, { exceptQuotationNo, transaction } = {}) => {
  const floors = await towerFloors(towerId, transaction);
  const allFloorIds = floors.map((floor) => floor.id);
  const quotations = await Quotation.findAll({
    where: {
      towerId,
      status: { [Op.in]: FLOOR_HOLDING_STATUSES },
      ...(exceptQuotationNo ? { quotationNo: { [Op.ne]: exceptQuotationNo } } : {}),
    },
    attributes: ["id", "quotationNo", "quotationCode", "status"],
    order: [["id", "ASC"]],
    transaction,
  });
  const coverage = await coverageOf(quotations, allFloorIds, transaction);
  return {
    floors,
    holders: quotations.map((quotation) => ({ quotation, ...coverage.get(quotation.id) })),
  };
};

// A floor can be in only one open or accepted quotation (409 otherwise).
const ensureFloorsFree = async (towerId, selection, { exceptQuotationNo, transaction } = {}) => {
  const { floors, holders } = await floorHolders(towerId, { exceptQuotationNo, transaction });
  const labelOf = new Map(floors.map((floor) => [floor.id, floor.floorLabel]));

  for (const holder of holders) {
    const shared = overlap(selection, holder);
    if (shared === true || shared.length) {
      const { quotationCode, status } = holder.quotation;
      const what = shared === true
        ? "every floor of this tower"
        : `floor(s) ${floorListText(shared.map((id) => labelOf.get(id)))}`;
      throw new FloorError(
        409,
        `${quotationCode} (${status.toLowerCase()}) already covers ${what}. ` +
          (status === "ACCEPTED"
            ? "A floor in an accepted quotation can't be quoted again; select other floors."
            : "Complete, revise or cancel it, or select other floors.")
      );
    }
  }
};

// Replaces the floors of a quotation (none stored when every floor is selected)
const replaceFloors = async (quotationId, selection, transaction) => {
  await QuotationFloor.destroy({ where: { quotationId }, transaction });
  if (selection.allFloors || !selection.floors.length) return;
  await QuotationFloor.bulkCreate(
    selection.floors.map((floor, index) => ({
      quotationId,
      floorId: floor.id,
      floorLabel: floor.floorLabel,
      sortOrder: index + 1,
    })),
    { transaction }
  );
};

// masterListId -> quantity of the estimation's room / floor items on the given floors
const quantitiesOnFloors = async (estimationId, floorIds, transaction) => {
  const totals = new Map();
  if (!floorIds.length) return totals;
  const rows = await ProspectEstimationRoomItem.findAll({
    where: { estimationId, floorId: { [Op.in]: floorIds } },
    attributes: ["masterListId", "quantity"],
    transaction,
  });
  rows.forEach((row) => {
    totals.set(row.masterListId, round2((totals.get(row.masterListId) || 0) + Number(row.quantity)));
  });
  return totals;
};

// Floors of an estimation's tower for the quotation form: each floor's item quantities and the
// quotation that already holds it (if any). exceptQuotationId: the quotation being edited.
const estimationFloors = async (estimationId, exceptQuotationId) => {
  const estimation = await ProspectEstimation.findByPk(estimationId, {
    attributes: ["id", "towerId", "estimationCode", "version"],
  });
  if (!estimation) throw new FloorError(404, "Reference BOQ (estimation) not found.");

  let exceptQuotationNo = null;
  if (exceptQuotationId) {
    const own = await Quotation.findByPk(exceptQuotationId, { attributes: ["id", "quotationNo", "towerId"] });
    if (own && own.towerId === estimation.towerId) exceptQuotationNo = own.quotationNo;
  }

  const [{ floors, holders }, items, roomItems] = await Promise.all([
    floorHolders(estimation.towerId, { exceptQuotationNo }),
    ProspectEstimationItem.findAll({
      where: { estimationId, lineType: "ITEM" },
      attributes: ["id", "masterListId", "quantity"],
    }),
    ProspectEstimationRoomItem.findAll({
      where: { estimationId },
      attributes: ["floorId", "masterListId", "quantity"],
    }),
  ]);

  const itemIdByMaster = new Map(items.map((item) => [item.masterListId, item.id]));
  const quantitiesByFloor = new Map();
  roomItems.forEach((row) => {
    const itemId = itemIdByMaster.get(row.masterListId);
    if (!row.floorId || !itemId) return;
    if (!quantitiesByFloor.has(row.floorId)) quantitiesByFloor.set(row.floorId, {});
    const quantities = quantitiesByFloor.get(row.floorId);
    quantities[itemId] = round2((quantities[itemId] || 0) + Number(row.quantity));
  });

  const takenBy = (floorId) => {
    const holder = holders.find((h) => h.allFloors || h.floorIds.includes(floorId));
    return holder
      ? { id: holder.quotation.id, quotationCode: holder.quotation.quotationCode, status: holder.quotation.status }
      : null;
  };

  return {
    estimationId: estimation.id,
    towerId: estimation.towerId,
    floors: floors.map((floor) => ({
      floorId: floor.id,
      floorLabel: floor.floorLabel,
      floorNo: floor.floorNo,
      floorZone: floor.floorZone,
      takenBy: takenBy(floor.id),
      // estimationItemId -> quantity on this floor
      quantities: quantitiesByFloor.get(floor.id) || {},
    })),
    // estimationItemId -> BOQ quantity (all floors)
    totals: Object.fromEntries(items.map((item) => [item.id, round2(item.quantity)])),
  };
};

module.exports = {
  FLOOR_HOLDING_STATUSES,
  FloorError,
  floorListText,
  towerFloors,
  resolveFloorSelection,
  currentFloorSelection,
  sameFloors,
  coverageOf,
  ensureFloorsFree,
  replaceFloors,
  quantitiesOnFloors,
  estimationFloors,
};
