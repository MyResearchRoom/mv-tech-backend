const {
  sequelize,
  Client,
  Project,
  ClientDocument,
  MasterDropdownValue,
} = require("../models");
const { MASTER_TYPE_CODES, CLIENT_DOCUMENT_MASTER, ACTIVITY_ACTIONS } = require("../utils/constants");
const { logActivity } = require("./activityLogService");

// Activity Timeline: a document of one project is logged against the project, others against the client.
// (A PO's document is part of the PO's own PO_CREATED / PO_UPDATED entry.)
const logDocument = (row, action, text, userId, transaction, extra = {}) =>
  logActivity(
    {
      entityType: row.projectId ? "project" : "client",
      entityId: row.projectId || row.clientId,
      action,
      details: `Document ${row.fileName} ${text}`,
      metadata: { clientDocumentId: row.id, fileName: row.fileName, clientId: row.clientId, projectId: row.projectId, ...extra },
      userId,
    },
    transaction
  );

/*
 * Client documents (Clients screen > Documents tab), table client_documents.
 *  - Uploaded from the Documents tab (source chosen by the user, never "Purchase Order"), or
 *  - the client's PO document, saved with the sales order (salesOrderId, source and type
 *    "Purchase Order"); replaced from the sales order, not from here. (Older POs: purchaseOrderId.)
 *  - source / document type are master_dropdown_values (CLIENT_DOCUMENT_SOURCE / _TYPE).
 */

const httpError = (status, message) => Object.assign(new Error(message), { status });

const SOURCE = MASTER_TYPE_CODES.CLIENT_DOCUMENT_SOURCE;
const TYPE = MASTER_TYPE_CODES.CLIENT_DOCUMENT_TYPE;

// A system master value by name (seeded by the client_documents migration).
const systemValueId = async (typeCode, name, transaction) => {
  const value = await MasterDropdownValue.findOne({ where: { typeCode, name }, attributes: ["id"], transaction });
  if (!value) {
    throw httpError(500, `Master dropdown value "${name}" (${typeCode}) is missing. Run the database migrations.`);
  }
  return value.id;
};

// A master value the user picked: must exist and be of the right typeCode.
const assertMasterValue = async (id, typeCode, label, transaction) => {
  const value = await MasterDropdownValue.findOne({ where: { id, typeCode }, attributes: ["id", "name"], transaction });
  if (!value) throw httpError(400, `Select a valid ${label}.`);
  return value;
};

const LIST_ATTRIBUTES = [
  "id", "clientId", "projectId", "purchaseOrderId", "salesOrderId", "workOrderId", "sourceId", "documentTypeId", "documentDate",
  "fileName", "contentType", "fileSize", "remarks", "uploadedBy", "createdAt", "updatedAt",
];

const LIST_INCLUDE = [
  { association: "source", attributes: ["id", "name", "isSystem"] },
  { association: "documentType", attributes: ["id", "name"] },
  { association: "project", attributes: ["id", "code", "name"] },
  { association: "purchaseOrder", attributes: ["id", "poCode", "clientPoNumber"] },
  { association: "salesOrder", attributes: ["id", "soNumber", "clientPoNumber"] },
  { association: "workOrder", attributes: ["id", "woNumber", "clientWoNumber"] },
  { association: "uploader", attributes: ["id", "name"] },
];

// fromSalesOrder: the client's PO document of a sales order (replaced from the sales order);
// fromWorkOrder: the client's WO document of a work order (replaced from the work order);
// fromPurchaseOrder: of an older PO that never got a sales order
const format = (row) => {
  const data = row.toJSON();
  return {
    ...data,
    fromSalesOrder: Boolean(data.salesOrderId),
    fromWorkOrder: Boolean(data.workOrderId),
    fromPurchaseOrder: Boolean(data.purchaseOrderId) && !data.salesOrderId,
  };
};

/* ---------------- reads ---------------- */

// GET /client/:id/documents ?projectId= &documentTypeId= &sourceId=   (newest first, no file data)
exports.list = async (clientId, { projectId, documentTypeId, sourceId } = {}) => {
  const client = await Client.findByPk(clientId, { attributes: ["id"] });
  if (!client) throw httpError(404, "Client not found.");
  const where = { clientId };
  if (projectId) where.projectId = projectId;
  if (documentTypeId) where.documentTypeId = documentTypeId;
  if (sourceId) where.sourceId = sourceId;
  const rows = await ClientDocument.findAll({
    where,
    attributes: LIST_ATTRIBUTES,
    include: LIST_INCLUDE,
    order: [["createdAt", "DESC"], ["id", "DESC"]],
  });
  return rows.map(format);
};

exports.getById = async (clientId, documentId) => {
  const row = await ClientDocument.findOne({
    where: { id: documentId, clientId },
    attributes: LIST_ATTRIBUTES,
    include: LIST_INCLUDE,
  });
  if (!row) throw httpError(404, "Document not found.");
  return format(row);
};

// The file itself (download / open).
exports.getFile = async (clientId, documentId) => {
  const row = await ClientDocument.unscoped().findOne({
    where: { id: documentId, clientId },
    attributes: ["id", "fileName", "contentType", "file"],
  });
  if (!row) throw httpError(404, "Document not found.");
  return row;
};

/* ---------------- Documents tab: upload / delete ---------------- */

// body: { sourceId, documentTypeId, documentDate?, projectId?, remarks? }   file: req.file (required)
exports.create = (clientId, body, file, userId) =>
  sequelize.transaction(async (transaction) => {
    if (!file) throw httpError(400, "Select the file to upload.");
    const client = await Client.findByPk(clientId, { attributes: ["id", "companyId"], transaction });
    if (!client) throw httpError(404, "Client not found.");

    const source = await assertMasterValue(body.sourceId, SOURCE, "source", transaction);
    if (source.name === CLIENT_DOCUMENT_MASTER.SOURCE_PURCHASE_ORDER) {
      throw httpError(400, "The client's PO document is uploaded from the sales order (Create / Edit sales order).");
    }
    if (source.name === CLIENT_DOCUMENT_MASTER.SOURCE_WORK_ORDER) {
      throw httpError(400, "The client's WO document is uploaded from the work order (Projects → Work Orders).");
    }
    await assertMasterValue(body.documentTypeId, TYPE, "document type", transaction);

    let projectId = null;
    if (body.projectId) {
      const project = await Project.findOne({ where: { id: body.projectId, clientId }, attributes: ["id"], transaction });
      if (!project) throw httpError(400, "The selected project does not belong to this client.");
      projectId = project.id;
    }

    const row = await ClientDocument.create(
      {
        companyId: client.companyId ?? null,
        clientId: client.id,
        projectId,
        sourceId: source.id,
        documentTypeId: Number(body.documentTypeId),
        documentDate: body.documentDate || null,
        fileName: file.originalname,
        contentType: file.mimetype,
        fileSize: file.size,
        file: file.buffer,
        remarks: body.remarks ? String(body.remarks).trim().slice(0, 255) || null : null,
        uploadedBy: userId,
      },
      { transaction }
    );
    const documentType = await MasterDropdownValue.findByPk(row.documentTypeId, { attributes: ["name"], transaction });
    await logDocument(row, ACTIVITY_ACTIONS.DOCUMENT_UPLOADED, "uploaded", userId, transaction, {
      documentType: documentType?.name,
      source: source.name,
    });
    return row.id;
  });

exports.remove = (clientId, documentId, userId = null) =>
  sequelize.transaction(async (transaction) => {
    const row = await ClientDocument.findOne({
      where: { id: documentId, clientId },
      attributes: ["id", "clientId", "projectId", "fileName", "purchaseOrderId", "salesOrderId", "workOrderId"],
      transaction,
    });
    if (!row) throw httpError(404, "Document not found.");
    if (row.workOrderId) {
      throw httpError(400, "This is the client's WO document of a work order. Replace it from that work order.");
    }
    if (row.salesOrderId) {
      throw httpError(400, "This is the client's PO document of a sales order. Replace it from that sales order.");
    }
    if (row.purchaseOrderId) {
      throw httpError(400, "This is a purchase order's document. Replace it from that purchase order, or delete the purchase order.");
    }
    await logDocument(row, ACTIVITY_ACTIONS.DOCUMENT_DELETED, "deleted", userId, transaction);
    await row.destroy({ transaction });
    return row.fileName;
  });

/* ---------------- purchase order document (used by clientPurchaseOrderService) ---------------- */

// Saves (or replaces) the client's PO file of a purchase order, inside the PO's transaction.
// po: the saved ClientPurchaseOrder; file: multer file.
exports.savePurchaseOrderDocument = async (po, file, userId, transaction) => {
  if (!file) return null;
  const values = {
    companyId: po.companyId ?? null,
    clientId: po.clientId,
    projectId: po.projectId,
    purchaseOrderId: po.id,
    sourceId: await systemValueId(SOURCE, CLIENT_DOCUMENT_MASTER.SOURCE_PURCHASE_ORDER, transaction),
    documentTypeId: await systemValueId(TYPE, CLIENT_DOCUMENT_MASTER.TYPE_PURCHASE_ORDER, transaction),
    documentDate: po.receivedOn || po.clientPoDate || null,
    fileName: file.originalname,
    contentType: file.mimetype,
    fileSize: file.size,
    file: file.buffer,
    remarks: `Purchase order ${po.poCode}`,
    uploadedBy: userId,
  };
  const existing = await ClientDocument.findOne({ where: { purchaseOrderId: po.id }, attributes: ["id"], transaction });
  if (existing) {
    await existing.update(values, { transaction });
    return existing.id;
  }
  const row = await ClientDocument.create(values, { transaction });
  return row.id;
};

/* ---------------- sales order document (used by salesOrderService) ---------------- */

// Saves (or replaces) the client's PO file of a sales order, inside the sales order's transaction.
// so: the saved SalesOrder (with its client PO details); file: multer file.
exports.saveSalesOrderDocument = async (so, file, userId, transaction) => {
  if (!file) return null;
  const values = {
    companyId: so.companyId ?? null,
    clientId: so.clientId,
    projectId: so.projectId ?? null,
    salesOrderId: so.id,
    sourceId: await systemValueId(SOURCE, CLIENT_DOCUMENT_MASTER.SOURCE_PURCHASE_ORDER, transaction),
    documentTypeId: await systemValueId(TYPE, CLIENT_DOCUMENT_MASTER.TYPE_PURCHASE_ORDER, transaction),
    documentDate: so.receivedOn || so.clientPoDate || null,
    fileName: file.originalname,
    contentType: file.mimetype,
    fileSize: file.size,
    file: file.buffer,
    remarks: `Client PO${so.clientPoNumber ? ` ${so.clientPoNumber}` : ""} · sales order ${so.soNumber}`.slice(0, 255),
    uploadedBy: userId,
  };
  const existing = await ClientDocument.findOne({ where: { salesOrderId: so.id }, attributes: ["id"], transaction });
  if (existing) {
    await existing.update(values, { transaction });
    return existing.id;
  }
  const row = await ClientDocument.create(values, { transaction });
  return row.id;
};

/* ---------------- work order document (used by workOrderService) ---------------- */

// Saves (or replaces) the client's WO file of a work order, inside the work order's transaction.
// wo: the saved WorkOrder; file: multer file.
exports.saveWorkOrderDocument = async (wo, file, userId, transaction) => {
  if (!file) return null;
  const values = {
    companyId: wo.companyId ?? null,
    clientId: wo.clientId,
    projectId: wo.projectId ?? null,
    workOrderId: wo.id,
    sourceId: await systemValueId(SOURCE, CLIENT_DOCUMENT_MASTER.SOURCE_WORK_ORDER, transaction),
    documentTypeId: await systemValueId(TYPE, CLIENT_DOCUMENT_MASTER.TYPE_WORK_ORDER, transaction),
    documentDate: wo.woReceivedOn || wo.clientWoDate || null,
    fileName: file.originalname,
    contentType: file.mimetype,
    fileSize: file.size,
    file: file.buffer,
    remarks: `Client WO${wo.clientWoNumber ? ` ${wo.clientWoNumber}` : ""} · work order ${wo.woNumber}`.slice(0, 255),
    uploadedBy: userId,
  };
  const existing = await ClientDocument.findOne({ where: { workOrderId: wo.id }, attributes: ["id"], transaction });
  if (existing) {
    await existing.update(values, { transaction });
    return existing.id;
  }
  const row = await ClientDocument.create(values, { transaction });
  return row.id;
};

// The client's WO file of a work order (open / download).
exports.getWorkOrderFile = async (workOrderId) => {
  const row = await ClientDocument.unscoped().findOne({
    where: { workOrderId },
    attributes: ["id", "fileName", "contentType", "file"],
  });
  if (!row) throw httpError(404, "No client WO document was uploaded for this work order.");
  return row;
};

exports.httpError = httpError;
