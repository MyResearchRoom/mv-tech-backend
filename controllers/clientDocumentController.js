const documentService = require("../services/clientDocumentService");

const sendError = (res, error, fallback, label) => {
  if (error.status) return res.status(error.status).json({ success: false, message: error.message });
  if (error.name === "SequelizeForeignKeyConstraintError") {
    return res.status(400).json({ success: false, message: "The selected source, document type or project no longer exists." });
  }
  console.error(`${label}:`, error);
  return res.status(500).json({ success: false, message: fallback });
};

// GET /api/client/:id/documents ?projectId= &documentTypeId= &sourceId=
exports.list = async (req, res) => {
  try {
    const data = await documentService.list(req.params.id, req.query);
    return res.status(200).json({ success: true, message: "Client documents fetched successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to get the client documents.", "List Client Documents Error");
  }
};

// GET /api/client/:id/documents/:documentId/file  (opens / downloads the file)
exports.getFile = async (req, res) => {
  try {
    const document = await documentService.getFile(req.params.id, req.params.documentId);
    res.setHeader("Content-Type", document.contentType || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(document.fileName || "document")}"`);
    return res.send(document.file);
  } catch (error) {
    return sendError(res, error, "Failed to get the document.", "Get Client Document File Error");
  }
};

// POST /api/client/:id/documents  (multipart: file + sourceId, documentTypeId, documentDate?, projectId?, remarks?)
exports.create = async (req, res) => {
  try {
    const id = await documentService.create(req.params.id, req.body, req.file, req.user.id);
    const data = await documentService.getById(req.params.id, id);
    return res.status(201).json({ success: true, message: "Document uploaded successfully.", data });
  } catch (error) {
    return sendError(res, error, "Failed to upload the document.", "Create Client Document Error");
  }
};

// DELETE /api/client/:id/documents/:documentId  (not a purchase order's document)
exports.remove = async (req, res) => {
  try {
    const fileName = await documentService.remove(req.params.id, req.params.documentId, req.user?.id);
    return res.status(200).json({ success: true, message: `${fileName} deleted successfully.` });
  } catch (error) {
    return sendError(res, error, "Failed to delete the document.", "Delete Client Document Error");
  }
};
