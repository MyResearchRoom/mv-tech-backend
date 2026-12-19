// const multer = require("multer");
// const path = require("path");

// const MAX_FILE_SIZE = 5 * 1024 * 1024;
// const MAX_FILES = 5;
// const storage = multer.memoryStorage();

// const upload = multer({
//   storage,
// });

// const inventoryDocumentUpload = multer({
//   storage,
//   limits: { fileSize: MAX_FILE_SIZE, files: 1 },
// }).single("document");

// const uploadFiles = (fields) => {
//   return upload.fields(fields);
// };

// // Drawings & documents: every file type (PDF, CAD, images, Word, Excel ...) except
// // programs and scripts, which could harm the computer of whoever downloads them.
// const BLOCKED_EXTENSIONS = [
//   ".exe", ".msi", ".com", ".scr", ".dll", ".bat", ".cmd", ".ps1", ".vbs", ".vbe",
//   ".js", ".jse", ".wsf", ".hta", ".jar", ".lnk", ".reg", ".sh",
// ];

// const drawingUpload = multer({
//   storage,
//   limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
//   fileFilter: (req, file, cb) => {
//     const extension = path.extname((file.originalname || "").trim()).toLowerCase();
//     if (!BLOCKED_EXTENSIONS.includes(extension)) return cb(null, true);
//     const err = new Error(`${extension} files are not allowed. Programs and scripts cannot be uploaded.`);
//     err.code = "INVALID_FILE_TYPE";
//     cb(err);
//   },
// }).fields([{ name: "drawings", maxCount: MAX_FILES }]);


// const uploadDrawings = (req, res, next) => {
//   drawingUpload(req, res, (err) => {
//     if (!err) return next();

//     let message = err.message;
//     if (err.code === "LIMIT_FILE_SIZE") message = "Each file must be 5 MB or smaller";
//     else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//       message = `You can upload at most ${MAX_FILES} files, in the 'drawings' field`;

//     if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
//       return res.status(400).json({ success: false, message });
//     }
//     return next(err);
//   });
// };

// // Employee form: 1 profile photo + up to 5 documents (5 MB each)
// const MAX_EMPLOYEE_DOCUMENTS = 5;
// const PROFILE_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png"];
// const EMPLOYEE_DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx"];

// const employeeFilesUpload = multer({
//   storage,
//   limits: { fileSize: MAX_FILE_SIZE, files: MAX_EMPLOYEE_DOCUMENTS + 1 },
//   fileFilter: (req, file, cb) => {
//     const extension = path.extname(file.originalname || "").toLowerCase();

//     if (file.fieldname === "profile" && PROFILE_IMAGE_EXTENSIONS.includes(extension)) {
//       return cb(null, true);
//     }
//     if (file.fieldname === "documents" && EMPLOYEE_DOCUMENT_EXTENSIONS.includes(extension)) {
//       return cb(null, true);
//     }

//     const err = new Error(
//       file.fieldname === "profile"
//         ? "Employee photo must be a JPG or PNG image"
//         : "Only PDF, JPG, PNG, DOC and DOCX documents are allowed"
//     );
//     err.code = "INVALID_FILE_TYPE";
//     cb(err);
//   },
// }).fields([
//   { name: "profile", maxCount: 1 },
//   { name: "documents", maxCount: MAX_EMPLOYEE_DOCUMENTS },
// ]);

// const employeeDocumentsUpload = multer({
//   storage,
//   limits: { fileSize: MAX_FILE_SIZE, files: MAX_EMPLOYEE_DOCUMENTS },
//   fileFilter: (req, file, cb) => {
//     const extension = path.extname(file.originalname || "").toLowerCase();
//     if (file.fieldname === "documents" && EMPLOYEE_DOCUMENT_EXTENSIONS.includes(extension)) {
//       return cb(null, true);
//     }

//     const err = new Error("Only PDF, JPG, PNG, DOC and DOCX documents are allowed");
//     err.code = "INVALID_FILE_TYPE";
//     cb(err);
//   },
// }).array("documents", MAX_EMPLOYEE_DOCUMENTS);

// const uploadEmployeeFiles = (req, res, next) => {
//   employeeFilesUpload(req, res, (err) => {
//     if (!err) return next();

//     let message = err.message;
//     if (err.code === "LIMIT_FILE_SIZE") message = "Each file must be 5 MB or smaller";
//     else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//       message = `Upload 1 photo in 'profile' and at most ${MAX_EMPLOYEE_DOCUMENTS} files in 'documents'`;

//     if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
//       return res.status(400).json({ success: false, message });
//     }
//     return next(err);
//   });
// };

// const uploadEmployeeDocuments = (req, res, next) => {
//   employeeDocumentsUpload(req, res, (err) => {
//     if (!err) return next();

//     let message = err.message;
//     if (err.code === "LIMIT_FILE_SIZE") message = "Each file must be 5 MB or smaller";
//     else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//       message = `Upload at most ${MAX_EMPLOYEE_DOCUMENTS} files in the 'documents' field`;

//     if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
//       return res.status(400).json({ success: false, message });
//     }
//     return next(err);
//   });
// };

// // Inventory item and master list photos: field "photos", JPG/PNG/WEBP, max 5 files, 5 MB each.
// // Controllers read them as req.files (array).
// const MAX_ITEM_PHOTOS = 5;
// const ITEM_PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];
// const ITEM_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

// const itemPhotosUpload = multer({
//   storage,
//   limits: { fileSize: MAX_FILE_SIZE, files: MAX_ITEM_PHOTOS },
//   fileFilter: (req, file, cb) => {
//     const extension = path.extname(file.originalname || "").toLowerCase();
//     if (ITEM_PHOTO_EXTENSIONS.includes(extension) && ITEM_PHOTO_MIME_TYPES.includes(file.mimetype)) {
//       return cb(null, true);
//     }
//     const err = new Error("Only JPG, PNG and WEBP photos are allowed");
//     err.code = "INVALID_FILE_TYPE";
//     cb(err);
//   },
// }).array("photos", MAX_ITEM_PHOTOS);

// const uploadInventoryPhotos = (req, res, next) => {
//   itemPhotosUpload(req, res, (err) => {
//     if (!err) return next();

//     let message = err.message;
//     if (err.code === "LIMIT_FILE_SIZE") message = "Each photo must be 5 MB or smaller";
//     else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//       message = `Upload at most ${MAX_ITEM_PHOTOS} photos in the 'photos' field`;

//     if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
//       return res.status(400).json({ success: false, message });
//     }
//     return next(err);
//   });
// };

// // Master list Excel bulk import: one .xlsx file in the "file" field (req.file).
// const MAX_EXCEL_FILE_SIZE = 10 * 1024 * 1024;

// const excelFileUpload = multer({
//   storage,
//   limits: { fileSize: MAX_EXCEL_FILE_SIZE, files: 1 },
//   fileFilter: (req, file, cb) => {
//     if (path.extname(file.originalname || "").toLowerCase() === ".xlsx") {
//       return cb(null, true);
//     }
//     const err = new Error("Only .xlsx Excel files are allowed");
//     err.code = "INVALID_FILE_TYPE";
//     cb(err);
//   },
// }).single("file");

// const uploadExcelFile = (req, res, next) => {
//   excelFileUpload(req, res, (err) => {
//     if (err) {
//       let message = err.message;
//       if (err.code === "LIMIT_FILE_SIZE") message = "Excel file must be 10 MB or smaller";
//       else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//         message = "Upload one .xlsx file in the 'file' field";

//       if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
//         return res.status(400).json({ success: false, message });
//       }
//       return next(err);
//     }

//     // bulkAddMasterList reads req.file.buffer directly, so a missing file must stop here
//     if (!req.file) {
//       return res.status(400).json({
//         success: false,
//         message: "Upload one .xlsx file in the 'file' field",
//       });
//     }
//     return next();
//   });
// };

// const uploadInventoryDocument = (req, res, next) => {
//   inventoryDocumentUpload(req, res, (err) => {
//     if (!err) return next();

//     let message = err.message;
//     if (err.code === "LIMIT_FILE_SIZE") message = "Document must be 5 MB or smaller";
//     else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//       message = "Upload at most one file in the 'document' field";

//     if (err instanceof multer.MulterError) {
//       return res.status(400).json({ success: false, message });
//     }
//     return next(err);
//   });
// };

// // Client purchase order: the client's PO document, one PDF / JPG / PNG in "document" (req.file), optional.
// const PO_DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];

// const poDocumentUpload = multer({
//   storage,
//   limits: { fileSize: MAX_FILE_SIZE, files: 1 },
//   fileFilter: (req, file, cb) => {
//     if (PO_DOCUMENT_EXTENSIONS.includes(path.extname(file.originalname || "").toLowerCase())) {
//       return cb(null, true);
//     }
//     const err = new Error("The PO document must be a PDF, JPG or PNG file");
//     err.code = "INVALID_FILE_TYPE";
//     cb(err);
//   },
// }).single("document");

// const uploadPoDocument = (req, res, next) => {
//   poDocumentUpload(req, res, (err) => {
//     if (!err) return next();

//     let message = err.message;
//     if (err.code === "LIMIT_FILE_SIZE") message = "The PO document must be 5 MB or smaller";
//     else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//       message = "Upload one file in the 'document' field";

//     if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
//       return res.status(400).json({ success: false, message });
//     }
//     return next(err);
//   });
// };

// // Work order: the client's WO document, one PDF / JPG / PNG / WEBP in "document" (req.file), optional.
// const WO_DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];

// const woDocumentUpload = multer({
//   storage,
//   limits: { fileSize: MAX_FILE_SIZE, files: 1 },
//   fileFilter: (req, file, cb) => {
//     if (WO_DOCUMENT_EXTENSIONS.includes(path.extname(file.originalname || "").toLowerCase())) {
//       return cb(null, true);
//     }
//     const err = new Error("The client WO document must be a PDF, JPG, PNG or WEBP file");
//     err.code = "INVALID_FILE_TYPE";
//     cb(err);
//   },
// }).single("document");

// const uploadWoDocument = (req, res, next) => {
//   woDocumentUpload(req, res, (err) => {
//     if (!err) return next();
//     let message = err.message;
//     if (err.code === "LIMIT_FILE_SIZE") message = "The client WO document must be 5 MB or smaller";
//     else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//       message = "Upload one file in the 'document' field";
//     if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
//       return res.status(400).json({ success: false, message });
//     }
//     return next(err);
//   });
// };

// // Client documents (Documents tab): one file in "file" (req.file), required.
// const CLIENT_DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx", ".xls", ".xlsx"];

// const clientDocumentUpload = multer({
//   storage,
//   limits: { fileSize: MAX_FILE_SIZE, files: 1 },
//   fileFilter: (req, file, cb) => {
//     if (CLIENT_DOCUMENT_EXTENSIONS.includes(path.extname(file.originalname || "").toLowerCase())) {
//       return cb(null, true);
//     }
//     const err = new Error("Only PDF, JPG, PNG, Word and Excel files are allowed");
//     err.code = "INVALID_FILE_TYPE";
//     cb(err);
//   },
// }).single("file");

// const uploadClientDocument = (req, res, next) => {
//   clientDocumentUpload(req, res, (err) => {
//     if (err) {
//       let message = err.message;
//       if (err.code === "LIMIT_FILE_SIZE") message = "The document must be 5 MB or smaller";
//       else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE")
//         message = "Upload one file in the 'file' field";
//       if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
//         return res.status(400).json({ success: false, message });
//       }
//       return next(err);
//     }
//     if (!req.file) {
//       return res.status(400).json({ success: false, message: "Select the file to upload" });
//     }
//     return next();
//   });
// };



// module.exports = {
//   upload,
//   uploadPoDocument,
//   uploadWoDocument,
//   uploadClientDocument,
//   uploadFiles,
//   uploadDrawings,
//   uploadInventoryDocument,
//   uploadEmployeeFiles,
//   uploadEmployeeDocuments,
//   MAX_EMPLOYEE_DOCUMENTS,
//   uploadInventoryPhotos,
//   uploadExcelFile,
//   MAX_ITEM_PHOTOS,
// };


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

// Drawings & documents: every file type (PDF, CAD, images, Word, Excel ...) except
// programs and scripts, which could harm the computer of whoever downloads them.
const BLOCKED_EXTENSIONS = [
  ".exe", ".msi", ".com", ".scr", ".dll", ".bat", ".cmd", ".ps1", ".vbs", ".vbe",
  ".js", ".jse", ".wsf", ".hta", ".jar", ".lnk", ".reg", ".sh",
];

const drawingUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (req, file, cb) => {
    const extension = path.extname((file.originalname || "").trim()).toLowerCase();
    if (!BLOCKED_EXTENSIONS.includes(extension)) return cb(null, true);
    const err = new Error(`${extension} files are not allowed. Programs and scripts cannot be uploaded.`);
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

// Work order: the client's WO document, one PDF / JPG / PNG / WEBP in "document" (req.file), optional.
const WO_DOCUMENT_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];

const woDocumentUpload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    if (WO_DOCUMENT_EXTENSIONS.includes(path.extname(file.originalname || "").toLowerCase())) {
      return cb(null, true);
    }
    const err = new Error("The client WO document must be a PDF, JPG, PNG or WEBP file");
    err.code = "INVALID_FILE_TYPE";
    cb(err);
  },
}).single("document");

const uploadWoDocument = (req, res, next) => {
  woDocumentUpload(req, res, (err) => {
    if (!err) return next();
    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "The client WO document must be 5 MB or smaller";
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

// Design & Drawings: PDF (up to 25 MB) and optional AutoCAD .dwg (up to 25 MB).
const DESIGN_DRAWING_MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_DESIGN_DRAWING_BATCH = 30;

const isPdfFile = (file) => path.extname((file.originalname || "").trim()).toLowerCase() === ".pdf";
const isDwgFile = (file) => path.extname((file.originalname || "").trim()).toLowerCase() === ".dwg";

const designDrawingBatchUpload = multer({
  storage,
  limits: { fileSize: DESIGN_DRAWING_MAX_FILE_SIZE, files: MAX_DESIGN_DRAWING_BATCH * 2 },
  fileFilter: (req, file, cb) => {
    const field = String(file.fieldname || "");
    if (/^pdf_\d+$/.test(field)) {
      if (isPdfFile(file)) return cb(null, true);
      const err = new Error("Only PDF files are allowed for drawing PDFs.");
      err.code = "INVALID_FILE_TYPE";
      return cb(err);
    }
    if (/^dwg_\d+$/.test(field)) {
      if (isDwgFile(file)) return cb(null, true);
      const err = new Error("Only .dwg files are allowed for AutoCAD drawings.");
      err.code = "INVALID_FILE_TYPE";
      return cb(err);
    }
    const err = new Error(`Unexpected file field: ${field}`);
    err.code = "INVALID_FILE_TYPE";
    return cb(err);
  },
}).any();

const uploadDesignDrawingBatch = (req, res, next) => {
  designDrawingBatchUpload(req, res, (err) => {
    if (!err) return next();

    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "Each drawing file must be 25 MB or smaller.";
    else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
      message = `Upload at most ${MAX_DESIGN_DRAWING_BATCH} drawings per batch.`;
    }
    if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
      return res.status(400).json({ success: false, message });
    }
    return next(err);
  });
};

const designDrawingRevisionUpload = multer({
  storage,
  limits: { fileSize: DESIGN_DRAWING_MAX_FILE_SIZE, files: 2 },
  fileFilter: (req, file, cb) => {
    if (file.fieldname === "pdf") {
      if (isPdfFile(file)) return cb(null, true);
      const err = new Error("Only PDF files are allowed for the drawing PDF.");
      err.code = "INVALID_FILE_TYPE";
      return cb(err);
    }
    if (file.fieldname === "dwg") {
      if (isDwgFile(file)) return cb(null, true);
      const err = new Error("Only .dwg files are allowed for the AutoCAD file.");
      err.code = "INVALID_FILE_TYPE";
      return cb(err);
    }
    const err = new Error(`Unexpected file field: ${file.fieldname}`);
    err.code = "INVALID_FILE_TYPE";
    return cb(err);
  },
}).fields([
  { name: "pdf", maxCount: 1 },
  { name: "dwg", maxCount: 1 },
]);

const uploadDesignDrawingRevision = (req, res, next) => {
  designDrawingRevisionUpload(req, res, (err) => {
    if (!err) return next();

    let message = err.message;
    if (err.code === "LIMIT_FILE_SIZE") message = "Each drawing file must be 25 MB or smaller.";
    else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
      message = "Upload one 'pdf' file and optionally one 'dwg' file.";
    }
    if (err instanceof multer.MulterError || err.code === "INVALID_FILE_TYPE") {
      return res.status(400).json({ success: false, message });
    }
    return next(err);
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

module.exports = {
  upload,
  uploadPoDocument,
  uploadWoDocument,
  uploadClientDocument,
  uploadFiles,
  uploadDrawings,
  uploadDesignDrawingBatch,
  uploadDesignDrawingRevision,
  uploadInventoryDocument,
  uploadEmployeeFiles,
  uploadEmployeeDocuments,
  MAX_EMPLOYEE_DOCUMENTS,
  uploadInventoryPhotos,
  uploadInventoryDocument,
  uploadExcelFile,
  MAX_ITEM_PHOTOS,
};

