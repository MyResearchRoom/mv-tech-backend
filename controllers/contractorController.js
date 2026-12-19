const contractorService = require("../services/contractorService");

const sendError = (res, error, fallback, label) => {
  if (error.status) return res.status(error.status).json({ success: false, message: error.message });
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ success: false, message: "This contractor code is already used. Please try again." });
  }
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

// GET /api/contractor/list?companyId=&status=&search=&page=&limit=
exports.list = async (req, res) => {
  try {
    const { data, pagination } = await contractorService.list(req.query);
    return res.status(200).json({ success: true, message: "Contractors fetched successfully.", data, pagination });
  } catch (error) {
    return sendError(res, error, "Failed to get contractors.", "List Contractors Error");
  }
};

// GET /api/contractor/getById/:id
exports.getById = async (req, res) => {
  try {
    const data = await contractorService.getById(req.params.id);
    return res.status(200).json({ success: true, message: "Contractor fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get the contractor.", "Get Contractor Error");
  }
};

// POST /api/contractor/add
exports.create = async (req, res) => {
  try {
    const data = await contractorService.create(req.body, req.user.id);
    return res.status(201).json({ success: true, message: `Contractor ${data.contractorCode} added.`, data });
  } catch (error) {
    return sendError(res, error, "Failed to add the contractor.", "Create Contractor Error");
  }
};

// PUT /api/contractor/edit/:id  (also Active / Inactive)
exports.update = async (req, res) => {
  try {
    const data = await contractorService.update(req.params.id, req.body, req.user.id);
    return res.status(200).json({ success: true, message: "Contractor updated successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to update the contractor.", "Update Contractor Error");
  }
};

// DELETE /api/contractor/delete/:id  (only if not used on a work order)
exports.remove = async (req, res) => {
  try {
    await contractorService.remove(req.params.id);
    return res.status(200).json({ success: true, message: "Contractor deleted." });
  } catch (error) {
    return sendError(res, error, "Failed to delete the contractor.", "Delete Contractor Error");
  }
};
