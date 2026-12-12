const multer = require("multer");
const path = require("path");

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 5;
const storage = multer.memoryStorage();

const upload = multer({
  storage,
});

const inventoryDocumentUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
}).single("document");

const uploadFiles = (fields) => {
  return upload.fields(fields);
};

const DRAWING_FORMATS = {
  ".pdf": "PDF",
  ".dwg": "DWG",
  ".dxf": "DXF",
  ".jpg": "JPG",
  ".jpeg": "JPG",
  ".png": "PNG",
};

const getDrawingFormat = (fileName) =>
  DRAWING_FORMATS[path.extname(fileName || "").toLowerCase()] || null;

const drawingUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (req, file, cb) => {
    if (getDrawingFormat(file.originalname)) return cb(null, true);
    const err = new Error("Only PDF, DWG, DXF, JPG and PNG files are allowed");
    err.code = "INVALID_FILE_TYPE";
    cb(err);
  },
}).fields([{ name: "drawings", maxCount: MAX_FILES }]);


const uploadDrawings = (req, res, next) => {
  drawingUpload(req, res, (err) => {
    if (!err) return next();

    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "Each file must be 5 MB or smaller";
    else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
      message = `You can upload at most ${MAX_FILES} files, in the 'drawings' field`;

    if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
      return res.status(400).json({ success: false, message });
    }
    return next(err);
  });
};

// Employee form: 1 profile photo + up to 5 documents (5 MB each)
const MAX_EMPLOYEE_DOCUMENTS = 5;
const PROFILE_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png"];
const EMPLOYEE_DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx"];

const employeeFilesUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_EMPLOYEE_DOCUMENTS + 1 },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();

    if (file.fieldname === "profile" && PROFILE_IMAGE_EXTENSIONS.includes(extension)) {
      return cb(null, true);
    }
    if (file.fieldname === "documents" && EMPLOYEE_DOCUMENT_EXTENSIONS.includes(extension)) {
      return cb(null, true);
    }

    const err = new Error(
      file.fieldname === "profile"
        ? "Employee photo must be a JPG or PNG image"
        : "Only PDF, JPG, PNG, DOC and DOCX documents are allowed"
    );
    err.code = "INVALID_FILE_TYPE";
    cb(err);
  },
}).fields([
  { name: "profile", maxCount: 1 },
  { name: "documents", maxCount: MAX_EMPLOYEE_DOCUMENTS },
]);

const employeeDocumentsUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_EMPLOYEE_DOCUMENTS },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    if (file.fieldname === "documents" && EMPLOYEE_DOCUMENT_EXTENSIONS.includes(extension)) {
      return cb(null, true);
    }

    const err = new Error("Only PDF, JPG, PNG, DOC and DOCX documents are allowed");
    err.code = "INVALID_FILE_TYPE";
    cb(err);
  },
}).array("documents", MAX_EMPLOYEE_DOCUMENTS);

const uploadEmployeeFiles = (req, res, next) => {
  employeeFilesUpload(req, res, (err) => {
    if (!err) return next();

    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "Each file must be 5 MB or smaller";
    else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
      message = `Upload 1 photo in 'profile' and at most ${MAX_EMPLOYEE_DOCUMENTS} files in 'documents'`;

    if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
      return res.status(400).json({ success: false, message });
    }
    return next(err);
  });
};

const uploadEmployeeDocuments = (req, res, next) => {
  employeeDocumentsUpload(req, res, (err) => {
    if (!err) return next();

    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "Each file must be 5 MB or smaller";
    else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
      message = `Upload at most ${MAX_EMPLOYEE_DOCUMENTS} files in the 'documents' field`;

    if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
      return res.status(400).json({ success: false, message });
    }
    return next(err);
  });
};

// Inventory item and master list photos: field "photos", JPG/PNG/WEBP, max 5 files, 5 MB each.
// Controllers read them as req.files (array).
const MAX_ITEM_PHOTOS = 5;
const ITEM_PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];
const ITEM_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

const itemPhotosUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_ITEM_PHOTOS },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    if (ITEM_PHOTO_EXTENSIONS.includes(extension) && ITEM_PHOTO_MIME_TYPES.includes(file.mimetype)) {
      return cb(null, true);
    }
    const err = new Error("Only JPG, PNG and WEBP photos are allowed");
    err.code = "INVALID_FILE_TYPE";
    cb(err);
  },
}).array("photos", MAX_ITEM_PHOTOS);

const uploadInventoryPhotos = (req, res, next) => {
  itemPhotosUpload(req, res, (err) => {
    if (!err) return next();

    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "Each photo must be 5 MB or smaller";
    else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
      message = `Upload at most ${MAX_ITEM_PHOTOS} photos in the 'photos' field`;

    if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
      return res.status(400).json({ success: false, message });
    }
    return next(err);
  });
};

// Master list Excel bulk import: one .xlsx file in the "file" field (req.file).
const MAX_EXCEL_FILE_SIZE = 10 * 1024 * 1024;

const excelFileUpload = multer({
  storage,
  limits: { fileSize: MAX_EXCEL_FILE_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    if (path.extname(file.originalname || "").toLowerCase() === ".xlsx") {
      return cb(null, true);
    }
    const err = new Error("Only .xlsx Excel files are allowed");
    err.code = "INVALID_FILE_TYPE";
    cb(err);
  },
}).single("file");

const uploadExcelFile = (req, res, next) => {
  excelFileUpload(req, res, (err) => {
    if (err) {
      let message = err.message;
      if (err.code === "LIMIT_FILE_SIZE") message = "Excel file must be 10 MB or smaller";
      else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
        message = "Upload one .xlsx file in the 'file' field";

      if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
        return res.status(400).json({ success: false, message });
      }
      return next(err);
    }

    // bulkAddMasterList reads req.file.buffer directly, so a missing file must stop here
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Upload one .xlsx file in the 'file' field",
      });
    }
    return next();
  });
};

const uploadInventoryDocument = (req, res, next) => {
  inventoryDocumentUpload(req, res, (err) => {
    if (!err) return next();

    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "Document must be 5 MB or smaller";
    else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
      message = "Upload at most one file in the 'document' field";

    if (err instanceof multer.MulterError) {
      return res.status(400).json({ success: false, message });
    }
    return next(err);
  });
};

// Client purchase order: the client's PO document, one PDF / JPG / PNG in "document" (req.file), optional.
const PO_DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];

const poDocumentUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    if (PO_DOCUMENT_EXTENSIONS.includes(path.extname(file.originalname || "").toLowerCase())) {
      return cb(null, true);
    }
    const err = new Error("The PO document must be a PDF, JPG or PNG file");
    err.code = "INVALID_FILE_TYPE";
    cb(err);
  },
}).single("document");

const uploadPoDocument = (req, res, next) => {
  poDocumentUpload(req, res, (err) => {
    if (!err) return next();

    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "The PO document must be 5 MB or smaller";
    else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
      message = "Upload one file in the 'document' field";

    if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
      return res.status(400).json({ success: false, message });
    }
    return next(err);
  });
};

// Client documents (Documents tab): one file in "file" (req.file), required.
const CLIENT_DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx", ".xls", ".xlsx"];

const clientDocumentUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    if (CLIENT_DOCUMENT_EXTENSIONS.includes(path.extname(file.originalname || "").toLowerCase())) {
      return cb(null, true);
    }
    const err = new Error("Only PDF, JPG, PNG, Word and Excel files are allowed");
    err.code = "INVALID_FILE_TYPE";
    cb(err);
  },
}).single("file");

const uploadClientDocument = (req, res, next) => {
  clientDocumentUpload(req, res, (err) => {
    if (err) {
      let message = err.message;
      if (err.code === "LIMIT_FILE_SIZE") message = "The document must be 5 MB or smaller";
      else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
        message = "Upload one file in the 'file' field";
      if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
        return res.status(400).json({ success: false, message });
      }
      return next(err);
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: "Select the file to upload" });
    }
    return next();
  });
};

module.exports = {
  upload,
  uploadPoDocument,
  uploadClientDocument,
  uploadFiles,
  uploadDrawings,
  uploadInventoryDocument,
  uploadEmployeeFiles,
  uploadEmployeeDocuments,
  getDrawingFormat,
  MAX_EMPLOYEE_DOCUMENTS,
  uploadInventoryPhotos,
  uploadExcelFile,
  MAX_ITEM_PHOTOS,
};

// {
//   "itemId": 2,
//   "entryDate": "2026-11-23",
//   "quantity": 10,
//   "rate": 1500,
//   "supplierName": "Metro Fire Equipments",
//   "remarks": "Opening purchase"
// }