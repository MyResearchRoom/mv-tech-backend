const workOrderService = require("../services/workOrderService");
const contractorOrders = require("../services/contractorWorkOrderService");
const { ADMIN } = require("../utils/constants");

const sendError = (res, error, fallback, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ success: false, message: "This number is already used. Please try again." });
  }
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

/** Runs a change, then sends the work order as it now is. */
const respond = (run, message, fallback, label, status = 200) => async (req, res) => {
  try {
    const id = await run(req);
    const data = await workOrderService.getById(id);
    return res.status(status).json({ success: true, message: typeof message === "function" ? message(data) : message, data });
  } catch (error) {
    return sendError(res, error, fallback, label);
  }
};

// multipart form: the lines arrive as a JSON string
const readBody = (req) => {
  const body = { ...req.body };
  if (typeof body.items === "string") {
    try {
      body.items = JSON.parse(body.items);
    } catch {
      throw Object.assign(new Error("The lines are not valid."), { status: 400 });
    }
  }
  return body;
};

// GET /api/workOrder/sources/:projectId?excludeWorkOrderId=  (confirmed sales orders with balances)
exports.sources = async (req, res) => {
  try {
    const data = await workOrderService.sources(req.params.projectId, req.query.excludeWorkOrderId);
    return res.status(200).json({ success: true, message: "Sales orders fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to load the sales orders of the project.", "Work Order Sources Error");
  }
};

// GET /api/workOrder/companies  (active companies, for "Installation by")
exports.companies = async (req, res) => {
  try {
    const data = await workOrderService.companies();
    return res.status(200).json({ success: true, message: "Companies fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to load companies.", "Work Order Companies Error");
  }
};

// GET /api/workOrder/list?projectId=&salesOrderId=&status=&companyId=
exports.list = async (req, res) => {
  try {
    const data = await workOrderService.list(req.query);
    return res.status(200).json({ success: true, message: "Work orders fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get work orders.", "List Work Orders Error");
  }
};

// GET /api/workOrder/getById/:id
exports.getById = async (req, res) => {
  try {
    const data = await workOrderService.getById(req.params.id);
    return res.status(200).json({ success: true, message: "Work order fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get the work order.", "Get Work Order Error");
  }
};

// GET /api/workOrder/:id/document  (the client's WO document)
exports.getDocument = async (req, res) => {
  try {
    const row = await workOrderService.getDocument(req.params.id);
    res.setHeader("Content-Type", row.contentType || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(row.fileName)}"`);
    return res.send(row.file);
  } catch (error) {
    return sendError(res, error, "Failed to get the client WO document.", "Get Work Order Document Error");
  }
};

exports.create = respond(
  (req) => workOrderService.create(readBody(req), req.file, req.user.id),
  (wo) => `Work order ${wo.woNumber} created as draft.`,
  "Failed to create the work order.",
  "Create Work Order Error",
  201
);
exports.update = respond(
  (req) => workOrderService.update(req.params.id, readBody(req), req.file, req.user.id),
  "Work order updated successfully.",
  "Failed to update the work order.",
  "Update Work Order Error"
);

exports.submit = respond((req) => workOrderService.submit(req.params.id, req.body, req.user.id), "Work order submitted for approval.", "Failed to submit the work order.", "Submit Work Order Error");
exports.approve = respond((req) => workOrderService.approve(req.params.id, req.body, req.user.id), "Work order approved and issued.", "Failed to approve the work order.", "Approve Work Order Error");
exports.reject = respond((req) => workOrderService.reject(req.params.id, req.body, req.user.id), "Work order sent back to draft.", "Failed to reject the work order.", "Reject Work Order Error");
exports.cancel = respond((req) => workOrderService.cancel(req.params.id, req.body, req.user.id), "Work order cancelled.", "Failed to cancel the work order.", "Cancel Work Order Error");

/* ---------- contractor work orders (part of an issued work order given to a contractor) ---------- */

const isAdmin = (req) => String(req.user?.roleDetails?.name || req.user?.role || "").trim().replace(/[\s_]+/g, "_").toUpperCase() === ADMIN;
const CO_MESSAGES = {
  submit: "Contractor work order submitted for approval.",
  approve: "Contractor work order approved and issued.",
  reject: "Contractor work order sent back to draft.",
  cancel: "Contractor work order cancelled.",
};

// POST /api/workOrder/:id/contractorOrders   PUT /api/workOrder/:id/contractorOrders/:coId  (draft)
exports.saveContractorOrder = respond(
  (req) => contractorOrders.save(req.params.id, req.params.coId, req.body, req.user.id),
  "Contractor work order saved.",
  "Failed to save the contractor work order.",
  "Save Contractor Work Order Error"
);

// PATCH /api/workOrder/:id/contractorOrders/:coId/(submit|approve|reject|cancel)
exports.contractorOrderAction = async (req, res) =>
  respond(
    () => contractorOrders.action(req.params.id, req.params.coId, req.params.action, req.body || {}, req.user.id, isAdmin(req)),
    CO_MESSAGES[req.params.action] || "Contractor work order updated.",
    "Failed to update the contractor work order.",
    "Contractor Work Order Action Error"
  )(req, res);
