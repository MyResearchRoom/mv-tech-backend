const { matchedData } = require("express-validator");
const designDrawingService = require("../services/designDrawingService");
const { validateQueryParams } = require("../utils/validateQueryParams");

const sendError = (res, error, fallback, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ success: false, message: "Duplicate drawing number." });
  }
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

exports.getMeta = async (req, res) => {
  try {
    const data = await designDrawingService.getMeta();
    return res.status(200).json({
      success: true,
      message: "Design & drawing options fetched successfully.",
      data,
    });
  } catch (error) {
    return sendError(res, error, "Failed to load drawing options.", "DesignDrawing Meta Error");
  }
};

exports.listProjects = async (req, res) => {
  try {
    const { page, limit, searchTerm, isAll } = validateQueryParams(req.query);
    const { companyId } = matchedData(req, { locations: ["query"] });
    const result = await designDrawingService.listProjects({
      companyId,
      searchTerm,
      page,
      limit,
      isAll,
    });
    return res.status(200).json({
      success: true,
      message: "Projects fetched successfully.",
      data: result.rows,
      totalDrawings: result.totalDrawings,
      pagination: result.pagination,
    });
  } catch (error) {
    return sendError(res, error, "Failed to load projects.", "DesignDrawing List Projects Error");
  }
};

exports.getProjectDrawings = async (req, res) => {
  try {
    const { prospectId, companyId } = matchedData(req, { locations: ["params", "query"] });
    const data = await designDrawingService.getProjectDrawings({ prospectId, companyId });
    return res.status(200).json({
      success: true,
      message: "Project drawings fetched successfully.",
      data,
    });
  } catch (error) {
    return sendError(res, error, "Failed to load project drawings.", "DesignDrawing Project Drawings Error");
  }
};

exports.getDrawingById = async (req, res) => {
  try {
    const { id, companyId } = matchedData(req, { locations: ["params", "query"] });
    const data = await designDrawingService.getDrawingById({ drawingId: id, companyId });
    return res.status(200).json({
      success: true,
      message: "Drawing fetched successfully.",
      data,
    });
  } catch (error) {
    return sendError(res, error, "Failed to load drawing.", "DesignDrawing Get By Id Error");
  }
};

exports.createBatch = async (req, res) => {
  try {
    const body = matchedData(req, { locations: ["body"] });
    const data = await designDrawingService.createBatch({
      ...body,
      files: req.files || [],
      userId: req.user.id,
    });
    return res.status(201).json({
      success: true,
      message: `${data.length} drawing${data.length === 1 ? "" : "s"} uploaded and sent to client.`,
      data,
    });
  } catch (error) {
    return sendError(res, error, "Failed to upload drawings.", "DesignDrawing Create Batch Error");
  }
};

exports.reviseDrawing = async (req, res) => {
  try {
    const { id } = matchedData(req, { locations: ["params"] });
    const body = matchedData(req, { locations: ["body"] });
    const pdfFile = req.files?.pdf?.[0] || null;
    const dwgFile = req.files?.dwg?.[0] || null;

    const data = await designDrawingService.reviseDrawing({
      drawingId: id,
      ...body,
      pdfFile,
      dwgFile,
      userId: req.user.id,
    });
    return res.status(201).json({
      success: true,
      message: "Drawing revision created and sent to client.",
      data,
    });
  } catch (error) {
    return sendError(res, error, "Failed to create revision.", "DesignDrawing Revise Error");
  }
};

exports.approveDrawing = async (req, res) => {
  try {
    const { id } = matchedData(req, { locations: ["params"] });
    const body = matchedData(req, { locations: ["body"] });
    const data = await designDrawingService.approveDrawing({
      drawingId: id,
      ...body,
      userId: req.user.id,
    });
    return res.status(200).json({
      success: true,
      message: "Drawing marked approved.",
      data,
    });
  } catch (error) {
    return sendError(res, error, "Failed to mark drawing approved.", "DesignDrawing Approve Error");
  }
};

exports.rejectDrawing = async (req, res) => {
  try {
    const { id } = matchedData(req, { locations: ["params"] });
    const body = matchedData(req, { locations: ["body"] });
    const data = await designDrawingService.rejectDrawing({
      drawingId: id,
      ...body,
      userId: req.user.id,
    });
    return res.status(200).json({
      success: true,
      message: "Drawing marked rejected.",
      data,
    });
  } catch (error) {
    return sendError(res, error, "Failed to mark drawing rejected.", "DesignDrawing Reject Error");
  }
};

exports.getFile = async (req, res) => {
  try {
    const { fileId, companyId } = matchedData(req, { locations: ["params", "query"] });
    const file = await designDrawingService.getFile({ fileId, companyId });
    res.setHeader("Content-Type", file.contentType || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${encodeURIComponent(file.fileName || "drawing")}"`
    );
    if (file.fileSize) res.setHeader("Content-Length", String(file.fileSize));
    return res.send(file.fileData);
  } catch (error) {
    return sendError(res, error, "Failed to load drawing file.", "DesignDrawing File Error");
  }
};
