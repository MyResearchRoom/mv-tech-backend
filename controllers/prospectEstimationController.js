const { matchedData } = require("express-validator");
const estimationService = require("../services/prospectEstimationService");
const { validateQueryParams } = require("../utils/validateQueryParams");

const handleError = (res, error, label, fallbackMessage) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({
      success: false,
      message: "This estimation was changed by someone else at the same time. Please reload and try again.",
    });
  }
  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(400).json({ success: false, message: "A referenced record does not exist." });
  }
  console.error(`${label} Error:`, error);
  return res.status(500).json({ success: false, message: fallbackMessage });
};

// Every edit replies with the full estimation it was saved into.
// newVersionCreated = true means a SENT / REJECTED estimation was copied into a new DRAFT version.
const sendEditResult = async (res, result, message) => {
  const data = await estimationService.getEstimationDetails(result.estimationId);
  return res.status(result.newVersionCreated ? 201 : 200).json({
    success: true,
    message: result.newVersionCreated
      ? `${message} A new version ${data.estimation.estimationCode} was created because the previous version was already sent or rejected.`
      : message,
    newVersionCreated: result.newVersionCreated,
    previousEstimationId: result.previousEstimationId,
    ...(result.summary ? { changes: result.summary } : {}),
    data,
  });
};

const body = (req) => matchedData(req, { locations: ["body"] });

exports.createEstimation = async (req, res) => {
  try {
    const id = await estimationService.createEstimation(body(req), req.user.id);
    const data = await estimationService.getEstimationDetails(id);
    return res.status(201).json({ success: true, message: "Estimation created successfully.", data });
  } catch (error) {
    return handleError(res, error, "Create Estimation", "Failed to create estimation.");
  }
};

// BOQ & Estimation tab: all estimations. Prospect view: ?prospectId=. latest=true: latest version per tower.
exports.listEstimations = async (req, res) => {
  try {
    const paging = validateQueryParams(req.query);
    const filters = matchedData(req, { locations: ["query"] });
    const { rows, count } = await estimationService.listEstimations(filters, paging);
    const { page, limit, isAll } = paging;
    return res.status(200).json({
      success: true,
      message: "Estimations fetched successfully.",
      data: rows,
      pagination: {
        totalRecords: count,
        totalPages: isAll ? (count > 0 ? 1 : 0) : Math.ceil(count / limit),
        currentPage: isAll ? 1 : page,
        itemsPerPage: isAll ? count : limit,
        isAll,
      },
    });
  } catch (error) {
    return handleError(res, error, "List Estimations", "Failed to get estimations.");
  }
};

exports.getEstimationById = async (req, res) => {
  try {
    const data = await estimationService.getEstimationDetails(req.params.id);
    return res.status(200).json({ success: true, message: "Estimation fetched successfully.", data });
  } catch (error) {
    return handleError(res, error, "Get Estimation", "Failed to get estimation.");
  }
};

// { estimation: { ...header, tower: { towerFloors: [floor -> floorItems / units -> rooms -> items] }, items, otherCharges },
//   previousEstimations: [older versions] }
exports.getLatestEstimationByTower = async (req, res) => {
  try {
    const data = await estimationService.getLatestEstimationWithLayout(req.params.towerId);
    return res.status(200).json({ success: true, message: "Latest estimation fetched successfully.", data });
  } catch (error) {
    return handleError(res, error, "Get Latest Estimation", "Failed to get estimation.");
  }
};

// only the item rows (quantity, price, labour & installation) of one estimation + master list details
exports.getEstimationItems = async (req, res) => {
  try {
    const data = await estimationService.getEstimationItems(req.params.id);
    return res.status(200).json({ success: true, message: "Estimation items fetched successfully.", data });
  } catch (error) {
    return handleError(res, error, "Get Estimation Items", "Failed to get estimation items.");
  }
};

// master list quantities tower-wise for a prospect project (latest version of each tower)
exports.getProjectItemQuantities = async (req, res) => {
  try {
    const data = await estimationService.getProjectItemQuantities(req.params.prospectProjectId);
    return res.status(200).json({ success: true, message: "Item quantities fetched successfully.", data });
  } catch (error) {
    return handleError(res, error, "Get Estimation Item Quantities", "Failed to get item quantities.");
  }
};

exports.getEstimationVersions = async (req, res) => {
  try {
    const data = await estimationService.listVersions(req.params.towerId);
    return res.status(200).json({ success: true, message: "Estimation versions fetched successfully.", data });
  } catch (error) {
    return handleError(res, error, "Get Estimation Versions", "Failed to get estimation versions.");
  }
};

// { rooms?, prices?, charges? } in one call
exports.updateEstimation = async (req, res) => {
  try {
    const result = await estimationService.updateEstimation(req.params.id, body(req), req.user.id);
    return sendEditResult(res, result, "Estimation updated successfully.");
  } catch (error) {
    return handleError(res, error, "Update Estimation", "Failed to update estimation.");
  }
};

exports.saveRoomItems = async (req, res) => {
  try {
    const result = await estimationService.saveRoomItems(req.params.id, body(req).rooms, req.user.id);
    return sendEditResult(res, result, "Room items saved successfully.");
  } catch (error) {
    return handleError(res, error, "Save Estimation Room Items", "Failed to save room items.");
  }
};

// floor-level items (basement, podium, ground ... floors without rooms)
exports.saveFloorItems = async (req, res) => {
  try {
    const result = await estimationService.saveFloorItems(req.params.id, body(req).floors, req.user.id);
    return sendEditResult(res, result, "Floor items saved successfully.");
  } catch (error) {
    return handleError(res, error, "Save Estimation Floor Items", "Failed to save floor items.");
  }
};

exports.bulkAssign = async (req, res) => {
  try {
    const result = await estimationService.bulkAssign(req.params.id, body(req), req.user.id);
    return sendEditResult(res, result, `Items assigned to ${result.summary.roomsChanged} room(s).`);
  } catch (error) {
    return handleError(res, error, "Bulk Assign Estimation Items", "Failed to assign items.");
  }
};

exports.updatePrices = async (req, res) => {
  try {
    const result = await estimationService.updatePrices(req.params.id, body(req).prices, req.user.id);
    return sendEditResult(res, result, "Prices updated successfully.");
  } catch (error) {
    return handleError(res, error, "Update Estimation Prices", "Failed to update prices.");
  }
};

exports.addCharges = async (req, res) => {
  try {
    const result = await estimationService.addCharges(req.params.id, body(req).charges, req.user.id);
    return sendEditResult(res, result, "Other charges added successfully.");
  } catch (error) {
    return handleError(res, error, "Add Estimation Charges", "Failed to add other charges.");
  }
};

exports.updateCharge = async (req, res) => {
  try {
    const result = await estimationService.updateCharge(req.params.id, req.params.chargeId, body(req), req.user.id);
    return sendEditResult(res, result, "Other charge updated successfully.");
  } catch (error) {
    return handleError(res, error, "Update Estimation Charge", "Failed to update other charge.");
  }
};

exports.deleteCharge = async (req, res) => {
  try {
    const result = await estimationService.deleteCharge(req.params.id, req.params.chargeId, req.user.id);
    return sendEditResult(res, result, "Other charge deleted successfully.");
  } catch (error) {
    return handleError(res, error, "Delete Estimation Charge", "Failed to delete other charge.");
  }
};

exports.sendEstimation = async (req, res) => {
  try {
    const id = await estimationService.sendEstimation(req.params.id, req.user.id);
    const data = await estimationService.getEstimationDetails(id);
    return res.status(200).json({ success: true, message: "Estimation marked as sent.", data });
  } catch (error) {
    return handleError(res, error, "Send Estimation", "Failed to send estimation.");
  }
};

exports.approveEstimation = async (req, res) => {
  try {
    const id = await estimationService.approveEstimation(req.params.id, req.user.id);
    const data = await estimationService.getEstimationDetails(id);
    return res.status(200).json({ success: true, message: "Estimation approved.", data });
  } catch (error) {
    return handleError(res, error, "Approve Estimation", "Failed to approve estimation.");
  }
};

exports.rejectEstimation = async (req, res) => {
  try {
    const id = await estimationService.rejectEstimation(req.params.id, body(req).reason, req.user.id);
    const data = await estimationService.getEstimationDetails(id);
    return res.status(200).json({
      success: true,
      message: "Estimation rejected. The next edit will create a new version.",
      data,
    });
  } catch (error) {
    return handleError(res, error, "Reject Estimation", "Failed to reject estimation.");
  }
};
