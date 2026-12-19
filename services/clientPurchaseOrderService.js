const { Op } = require("sequelize");
const {
  sequelize,
  Client,
  Project,
  Quotation,
  QuotationItem,
  ProspectEstimationItem,
  DirectQuotation,
  DirectQuotationItem,
  ClientPurchaseOrder,
  ClientPurchaseOrderItem,
  ClientDocument,
  SalesOrder,
} = require("../models");
const clientDocumentService = require("./clientDocumentService");
const towerProjects = require("./towerProjectService");
const { logActivity } = require("./activityLogService");
const { ACTIVITY_ACTIONS } = require("../utils/constants");

// Activity Timeline: a project PO is logged against its project (the client's timeline shows its
// projects' rows too); a direct-quotation PO has no project and is logged against the client.
const logPurchaseOrder = (po, action, text, userId, transaction, extra = {}) =>
  logActivity(
    {
      entityType: po.projectId ? "project" : "client",
      entityId: po.projectId || po.clientId,
      action,
      details: `Purchase order ${po.poCode}${po.clientPoNumber ? ` (client PO ${po.clientPoNumber})` : ""} ${text}`,
      metadata: {
        purchaseOrderId: po.id,
        poCode: po.poCode,
        clientPoNumber: po.clientPoNumber,
        clientId: po.clientId,
        projectId: po.projectId,
        quotationSource: po.quotationSource,
        quotationId: po.quotationId,
        directQuotationId: po.directQuotationId,
        ...extra,
      },
      userId,
    },
    transaction
  );

/*
 * Client purchase order (PO) against an accepted quotation. Two kinds of quotation (quotationSource):
 *  - PROJECT: a project's accepted quotation (quotations). Lines are its own quotation_items, or the
 *    reference BOQ's lines for a quotation saved before quotation_items existed.
 *  - DIRECT: an accepted direct quotation of the Quotations page (direct_quotations). Lines are its
 *    direct_quotation_items; no project, no labour, no discount.
 *  - One PO per accepted quotation.
 *  - Rate, GST % and labour come from the quotation and cannot be changed: only the quantity
 *    (more or less than quoted, 0 leaves the line out).
 *  - The quotation's discount is applied at the same percentage to the PO value.
 *  - Amounts are always calculated here, never taken from the request.
 */

const SOURCE_PROJECT = "PROJECT";
const SOURCE_DIRECT = "DIRECT";
const sourceOf = (value) => (String(value || "").toUpperCase() === SOURCE_DIRECT ? SOURCE_DIRECT : SOURCE_PROJECT);

const MAX_QUANTITY = 99999999.99;
const PO_PREFIX = "CPO";

const httpError = (status, message) => Object.assign(new Error(message), { status });
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// same formula as the quotation / estimation (labour & installation carries its own GST %)
const calculateLine = ({ quantity, unitPrice, gstRate, labourInstallationCharge, labourInstallationGstPercent }) => {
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

const LINE_FIELDS = ["lineType", "masterListId", "itemCode", "name", "brand", "modelNumber", "hsnCode", "unit"];

// lineKey identifies a quotation line in the request:
// "Q<quotationItemId>", "E<estimationItemId>" (project quotation) or "D<directQuotationItemId>" (direct)
const lineKeyOf = ({ quotationItemId, estimationItemId, directQuotationItemId }) =>
  directQuotationItemId ? `D${directQuotationItemId}` : quotationItemId ? `Q${quotationItemId}` : `E${estimationItemId}`;

const toSourceLine = (row, { quotationItemId, estimationItemId, directQuotationItemId }) => ({
  lineKey: lineKeyOf({ quotationItemId, estimationItemId, directQuotationItemId }),
  quotationItemId: quotationItemId || null,
  estimationItemId: estimationItemId || null,
  directQuotationItemId: directQuotationItemId || null,
  ...Object.fromEntries(LINE_FIELDS.map((key) => [key, row[key] ?? null])),
  quotedQuantity: round2(row.quantity),
  unitPrice: round2(row.unitPrice),
  gstRate: round2(row.gstRate),
  labourInstallationCharge: row.lineType === "ITEM" ? round2(row.labourInstallationCharge) : 0,
  labourInstallationGstPercent: row.lineType === "ITEM" ? round2(row.labourInstallationGstPercent || 0) : 0,
});

// The accepted quotation's lines (items first, then other charges)
const quotationLines = async (quotation, transaction) => {
  const own = await QuotationItem.findAll({
    where: { quotationId: quotation.id },
    order: [["sortOrder", "ASC"], ["id", "ASC"]],
    transaction,
  });
  if (own.length) {
    return own.map((row) =>
      toSourceLine(row, { quotationItemId: row.id, estimationItemId: row.estimationItemId })
    );
  }
  const boq = await ProspectEstimationItem.findAll({
    where: { estimationId: quotation.estimationId },
    order: [["lineType", "ASC"], ["name", "ASC"], ["id", "ASC"]],
    transaction,
  });
  return boq.map((row) => toSourceLine(row, { estimationItemId: row.id }));
};

// The accepted direct quotation's lines (no labour: labour fields stay 0)
const directQuotationLines = async (quotation, transaction) => {
  const rows = await DirectQuotationItem.findAll({
    where: { quotationId: quotation.id },
    order: [["sortOrder", "ASC"], ["id", "ASC"]],
    transaction,
  });
  return rows.map((row) =>
    toSourceLine(
      { ...row.toJSON(), labourInstallationCharge: 0, labourInstallationGstPercent: 0 },
      { directQuotationItemId: row.id }
    )
  );
};

const linesOf = (source, quotation, transaction) =>
  source === SOURCE_DIRECT ? directQuotationLines(quotation, transaction) : quotationLines(quotation, transaction);

// share of the quotation total given as discount (same share is taken off the PO)
const discountShare = (quotation) => {
  const discount = Number(quotation.discountAmount || 0);
  const beforeDiscount = Number(quotation.grandTotal || 0) + discount;
  return discount > 0 && beforeDiscount > 0 ? discount / beforeDiscount : 0;
};

const totalsOf = (lines, share) => {
  const sum = lines.reduce(
    (acc, line) => ({
      subTotal: acc.subTotal + line.taxableAmount,
      gstTotal: acc.gstTotal + line.gstAmount + line.labourInstallationGstAmount,
      labourTotal: acc.labourTotal + line.labourInstallationAmount,
      total: acc.total + line.totalPrice,
    }),
    { subTotal: 0, gstTotal: 0, labourTotal: 0, total: 0 }
  );
  const discountAmount = round2(sum.total * share);
  return {
    subTotal: round2(sum.subTotal),
    gstTotal: round2(sum.gstTotal),
    labourTotal: round2(sum.labourTotal),
    discountAmount,
    grandTotal: round2(sum.total - discountAmount),
  };
};

// The accepted quotation, its project and client; checks the quotation belongs to the client.
const loadAcceptedQuotation = async (quotationId, clientId, transaction) => {
  const quotation = await Quotation.findByPk(quotationId, { transaction });
  if (!quotation) throw httpError(404, "Quotation not found.");
  if (quotation.status !== "ACCEPTED") {
    throw httpError(409, "A purchase order can only be created for an accepted quotation.");
  }
  // the project made from this quotation, or the project of its tower (another floor-wise quotation)
  const project = await towerProjects.projectForQuotation(quotation, {
    attributes: ["id", "code", "name", "clientId", "companyId", "location"],
    transaction,
  });
  if (!project) throw httpError(409, "This quotation's tower has not been converted into a project yet.");
  if (clientId && Number(project.clientId) !== Number(clientId)) {
    throw httpError(404, "Quotation not found for this client.");
  }
  return { quotation, project };
};

// The accepted direct quotation; checks it belongs to the client. No project.
const loadAcceptedDirectQuotation = async (directQuotationId, clientId, transaction) => {
  const quotation = await DirectQuotation.findByPk(directQuotationId, { transaction });
  if (!quotation) throw httpError(404, "Quotation not found.");
  if (clientId && Number(quotation.clientId) !== Number(clientId)) {
    throw httpError(404, "Quotation not found for this client.");
  }
  if (quotation.status !== "ACCEPTED") {
    throw httpError(409, "A purchase order can only be created for an accepted quotation.");
  }
  return { quotation, project: null };
};

const loadQuotation = (source, id, clientId, transaction) =>
  source === SOURCE_DIRECT
    ? loadAcceptedDirectQuotation(id, clientId, transaction)
    : loadAcceptedQuotation(id, clientId, transaction);

// PO column that links it to its quotation: one PO per quotation
const quotationWhere = (source, quotationId) =>
  source === SOURCE_DIRECT ? { directQuotationId: quotationId } : { quotationId };

// default delivery location of a new PO: the quotation's, else (direct) its site address
const quotationDeliveryLocation = (quotation) =>
  textOrNull(quotation.deliveryLocation ?? quotation.siteAddress)?.slice(0, 500) ?? null;

// request items [{ lineKey, quantity }] -> PO lines. A line not sent keeps the quoted quantity.
const buildLines = (sourceLines, items = []) => {
  const byKey = new Map(sourceLines.map((line) => [line.lineKey, line]));
  const quantities = new Map();
  for (const item of items) {
    const key = String(item?.lineKey ?? "");
    if (!byKey.has(key)) throw httpError(400, `Line ${key || "(empty)"} is not part of the quotation.`);
    const quantity = Number(item.quantity);
    if (!Number.isFinite(quantity) || quantity < 0 || quantity > MAX_QUANTITY) {
      throw httpError(400, `Quantity of "${byKey.get(key).name}" must be between 0 and ${MAX_QUANTITY}.`);
    }
    quantities.set(key, round2(quantity));
  }

  const lines = sourceLines
    .map((line) => ({ ...line, quantity: quantities.has(line.lineKey) ? quantities.get(line.lineKey) : line.quotedQuantity }))
    .filter((line) => line.quantity > 0)
    .map((line) => ({ ...line, ...calculateLine(line) }));

  if (!lines.some((line) => line.lineType === "ITEM")) {
    throw httpError(400, "Enter a quantity for at least one item.");
  }
  return lines;
};

const nextPoCode = async (transaction) => {
  const prefix = `${PO_PREFIX}-${new Date().getFullYear()}-`;
  const last = await ClientPurchaseOrder.findOne({
    where: { poCode: { [Op.like]: `${prefix}%` } },
    attributes: ["poCode"],
    order: [["id", "DESC"]],
    lock: transaction.LOCK.UPDATE,
    transaction,
  });
  const lastNo = last ? Number(String(last.poCode).slice(prefix.length)) || 0 : 0;
  return `${prefix}${String(lastNo + 1).padStart(4, "0")}`;
};

const textOrNull = (value) => {
  const text = value === undefined || value === null ? "" : String(value).trim();
  return text || null;
};

const readHeader = (body, { partial = false } = {}) => {
  const header = {};
  const set = (key, value) => {
    if (!partial || body[key] !== undefined) header[key] = value;
  };
  set("clientPoNumber", textOrNull(body.clientPoNumber));
  set("clientPoDate", textOrNull(body.clientPoDate));
  set("receivedOn", textOrNull(body.receivedOn));
  set("deliveryLocation", textOrNull(body.deliveryLocation));
  set("remarks", textOrNull(body.remarks));
  if ("clientPoDate" in header && !header.clientPoDate) throw httpError(400, "Client PO date is required.");
  return header;
};

// the client's PO number is optional, but a client cannot use the same number on two POs
const assertPoNumberFree = async (clientId, clientPoNumber, exceptId, transaction) => {
  if (!clientPoNumber) return;
  const where = { clientId, clientPoNumber };
  if (exceptId) where.id = { [Op.ne]: exceptId };
  const other = await ClientPurchaseOrder.findOne({ where, attributes: ["poCode"], transaction });
  if (other) {
    throw httpError(409, `Client PO number "${clientPoNumber}" is already used on purchase order ${other.poCode}.`);
  }
};

// The client's PO file is kept in client_documents (purchaseOrderId), so it is also listed
// in the client's Documents tab. Only its name / type here, never the file.
const PO_DOCUMENT_INCLUDE = { association: "poDocument", attributes: ["id", "fileName", "contentType", "fileSize"] };

const documentSummary = (poDocument) => ({
  hasDocument: Boolean(poDocument),
  documentId: poDocument?.id ?? null,
  documentName: poDocument?.fileName ?? null,
  documentContentType: poDocument?.contentType ?? null,
});

// A PO with a live sales order (draft / confirmed / completed) is locked: cancel the sales order first.
// exceptSalesOrderId: the draft sales order that is editing its own PO (Sales Orders tab).
const assertNoSalesOrder = async (purchaseOrderId, action, transaction, exceptSalesOrderId = null) => {
  const so = await SalesOrder.findOne({
    where: {
      purchaseOrderId,
      status: SalesOrder.LIVE_STATUSES,
      ...(exceptSalesOrderId ? { id: { [Op.ne]: exceptSalesOrderId } } : {}),
    },
    attributes: ["soNumber"],
    transaction,
  });
  if (so) {
    throw httpError(409, `This purchase order has sales order ${so.soNumber}, so it can't be ${action}. Cancel the sales order first.`);
  }
};

const saveLines = async (purchaseOrderId, lines, transaction) => {
  await ClientPurchaseOrderItem.destroy({ where: { purchaseOrderId }, transaction });
  await ClientPurchaseOrderItem.bulkCreate(
    lines.map(({ lineKey, ...line }, index) => ({ ...line, purchaseOrderId, sortOrder: index + 1 })),
    { transaction }
  );
};


/* ---------------- reads ---------------- */

// GET draft: everything the Create / Edit PO form needs. Every quotation line is listed with
// its quoted quantity; quantity is the quoted one for a new PO, or the PO's (0 = left out) when
// the quotation already has a PO (purchaseOrder is then that PO's header).
// source: PROJECT (quotationId of quotations) | DIRECT (id of direct_quotations)
exports.getDraft = async (clientId, quotationId, source = SOURCE_PROJECT) => {
  source = sourceOf(source);
  const { quotation, project } = await loadQuotation(source, quotationId, clientId);
  const existing = await ClientPurchaseOrder.findOne({
    where: quotationWhere(source, quotation.id),
    include: [
      { association: "items", attributes: ["quotationItemId", "estimationItemId", "directQuotationItemId", "quantity"] },
      PO_DOCUMENT_INCLUDE,
    ],
  });
  const poQty = existing ? new Map(existing.items.map((row) => [lineKeyOf(row), round2(row.quantity)])) : null;
  const quantityOf = (line) => (poQty ? poQty.get(line.lineKey) ?? 0 : line.quotedQuantity);

  const lines = await linesOf(source, quotation);
  let purchaseOrder = null;
  if (existing) {
    const { items, poDocument, ...header } = existing.toJSON();
    purchaseOrder = { ...header, ...documentSummary(poDocument) };
  }
  return {
    purchaseOrder,
    quotationSource: source,
    quotation: {
      id: quotation.id,
      quotationCode: quotation.quotationCode,
      title: quotation.title,
      grandTotal: round2(quotation.grandTotal),
      discountAmount: round2(quotation.discountAmount || 0),
      deliveryLocation: quotationDeliveryLocation(quotation),
      acceptedAt: quotation.acceptedAt,
    },
    // null for a direct quotation
    project: project ? { id: project.id, code: project.code, name: project.name, location: project.location } : null,
    // not rounded, so the form's totals match the saved ones exactly
    discountPercent: discountShare(quotation) * 100,
    lines: lines.map((line) => {
      const quantity = quantityOf(line);
      return { ...line, quantity, ...calculateLine({ ...line, quantity }) };
    }),
  };
};

const DETAIL_INCLUDE = [
  { association: "items", separate: true, order: [["sortOrder", "ASC"], ["id", "ASC"]] },
  { association: "client", attributes: ["id", "clientCode", "name"] },
  { association: "project", attributes: ["id", "code", "name"], include: [{ association: "sourceTower", attributes: ["id", "towerName"] }] },
  { association: "quotation", attributes: ["id", "quotationCode", "title", "grandTotal", "acceptedAt"] },
  {
    association: "directQuotation",
    attributes: ["id", "quotationNo", "revision", "quotationCode", "title", "grandTotal", "acceptedAt", "siteAddress"],
  },
  { association: "creator", attributes: ["id", "name"] },
  { association: "updater", attributes: ["id", "name"] },
  PO_DOCUMENT_INCLUDE,
];

const format = (row) => {
  const { poDocument, ...data } = row.toJSON();
  return {
    ...data,
    ...documentSummary(poDocument),
    differenceAmount: round2(Number(data.grandTotal) - Number(data.quotationTotal)),
  };
};

exports.getById = async (id) => {
  const po = await ClientPurchaseOrder.findByPk(id, { include: DETAIL_INCLUDE });
  if (!po) throw httpError(404, "Purchase order not found.");
  return format(po);
};

// ?clientId= &projectId= &quotationId= &directQuotationId= &quotationSource=PROJECT|DIRECT
exports.list = async ({ clientId, projectId, quotationId, directQuotationId, quotationSource } = {}) => {
  const where = {};
  if (clientId) where.clientId = clientId;
  if (projectId) where.projectId = projectId;
  if (quotationId) where.quotationId = quotationId;
  if (directQuotationId) where.directQuotationId = directQuotationId;
  if (quotationSource) where.quotationSource = sourceOf(quotationSource);
  const rows = await ClientPurchaseOrder.findAll({
    where,
    include: DETAIL_INCLUDE.filter((include) => include.association !== "items"),
    order: [["createdAt", "DESC"], ["id", "DESC"]],
  });
  return rows.map(format);
};

// The PO's file from client_documents: { fileName, contentType, file }.
exports.getDocument = async (id) => {
  const po = await ClientPurchaseOrder.findByPk(id, { attributes: ["id"] });
  if (!po) throw httpError(404, "Purchase order not found.");
  const document = await ClientDocument.unscoped().findOne({
    where: { purchaseOrderId: po.id },
    attributes: ["id", "fileName", "contentType", "file"],
  });
  if (!document) throw httpError(404, "No document was uploaded for this purchase order.");
  return document;
};

/* ---------------- create / edit ---------------- */

// body: { clientId, quotationSource?: PROJECT | DIRECT,
//         quotationId (PROJECT) | directQuotationId (DIRECT),
//         clientPoNumber?, clientPoDate, receivedOn?, deliveryLocation?, remarks?,
//         items: [{ lineKey, quantity }] }   file: client's PO document (optional)
exports.create = (body, file, userId) =>
  sequelize.transaction((transaction) => createInTransaction(body, file, userId, transaction).then((po) => po.id));

// create, inside the caller's transaction (also used by the sales order service); returns the PO
const createInTransaction = async (body, file, userId, transaction) => {
    const source = sourceOf(body.quotationSource);
    const isDirect = source === SOURCE_DIRECT;
    const { quotation, project } = await loadQuotation(
      source,
      isDirect ? body.directQuotationId : body.quotationId,
      body.clientId,
      transaction
    );

    const existing = await ClientPurchaseOrder.findOne({
      where: quotationWhere(source, quotation.id),
      attributes: ["poCode"],
      transaction,
    });
    if (existing) throw httpError(409, `Purchase order ${existing.poCode} already exists for this quotation.`);

    const clientId = project ? project.clientId : quotation.clientId;
    const header = readHeader(body);
    await assertPoNumberFree(clientId, header.clientPoNumber, null, transaction);

    const lines = buildLines(await linesOf(source, quotation, transaction), body.items);
    const client = await Client.findByPk(clientId, { attributes: ["id", "companyId"], transaction });

    const po = await ClientPurchaseOrder.create(
      {
        ...header,
        deliveryLocation: header.deliveryLocation ?? quotationDeliveryLocation(quotation),
        receivedOn: header.receivedOn ?? header.clientPoDate,
        poCode: await nextPoCode(transaction),
        companyId: project?.companyId ?? client?.companyId ?? quotation.companyId ?? null,
        clientId,
        quotationSource: source,
        projectId: project?.id ?? null,
        quotationId: isDirect ? null : quotation.id,
        directQuotationId: isDirect ? quotation.id : null,
        quotationTotal: round2(quotation.grandTotal),
        ...totalsOf(lines, discountShare(quotation)),
        createdBy: userId,
        updatedBy: userId,
      },
      { transaction }
    );
    await saveLines(po.id, lines, transaction);
    await clientDocumentService.savePurchaseOrderDocument(po, file, userId, transaction);
    await logPurchaseOrder(po, ACTIVITY_ACTIONS.PO_CREATED, `received against quotation ${quotation.quotationCode}`, userId, transaction, {
      quotationCode: quotation.quotationCode,
      document: file ? file.originalname : null,
    });
    return po;
};

// Same body as create without quotationId; header fields and items are optional.
// Lines not sent keep their current PO quantity.
exports.update = (id, body, file, userId) =>
  sequelize.transaction((transaction) => updateInTransaction(id, body, file, userId, transaction).then((po) => po.id));

// update, inside the caller's transaction; returns the PO.
// exceptSalesOrderId: the draft sales order of this PO that is being edited together with it.
const updateInTransaction = async (id, body, file, userId, transaction, { exceptSalesOrderId = null } = {}) => {
    const po = await ClientPurchaseOrder.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!po) throw httpError(404, "Purchase order not found.");
    await assertNoSalesOrder(po.id, "edited", transaction, exceptSalesOrderId);

    const header = readHeader(body, { partial: true });
    await assertPoNumberFree(po.clientId, header.clientPoNumber, po.id, transaction);

    const changes = { ...header, updatedBy: userId };

    if (Array.isArray(body.items)) {
      const source = sourceOf(po.quotationSource);
      const quotation =
        source === SOURCE_DIRECT
          ? await DirectQuotation.findByPk(po.directQuotationId, { transaction })
          : await Quotation.findByPk(po.quotationId, { transaction });
      if (!quotation) throw httpError(409, "The quotation of this purchase order no longer exists.");
      const current = await ClientPurchaseOrderItem.findAll({ where: { purchaseOrderId: po.id }, transaction });
      const currentQty = new Map(current.map((row) => [lineKeyOf(row), round2(row.quantity)]));
      const sourceLines = await linesOf(source, quotation, transaction);
      // start from the PO's saved quantities (a line left out of the PO stays at 0), then apply the request
      const items = [
        ...sourceLines.map((line) => ({ lineKey: line.lineKey, quantity: currentQty.get(line.lineKey) ?? 0 })),
        ...body.items,
      ];
      const lines = buildLines(sourceLines, items);
      await saveLines(po.id, lines, transaction);
      Object.assign(changes, totalsOf(lines, discountShare(quotation)));
    }

    await po.update(changes, { transaction });
    // a new file replaces the PO's document (dates / code taken from the updated PO)
    await clientDocumentService.savePurchaseOrderDocument(po, file, userId, transaction);
    await logPurchaseOrder(po, ACTIVITY_ACTIONS.PO_UPDATED, "updated", userId, transaction, {
      itemsChanged: Array.isArray(body.items) || null,
      document: file ? file.originalname : null,
    });
    return po;
};

// Deletes the PO, its lines and its document; the quotation is then free for a new PO.
exports.remove = (id, userId = null) =>
  sequelize.transaction(async (transaction) => {
    const po = await ClientPurchaseOrder.findByPk(id, {
      attributes: ["id", "poCode", "clientPoNumber", "clientId", "projectId", "quotationSource", "quotationId", "directQuotationId"],
      transaction,
    });
    if (!po) throw httpError(404, "Purchase order not found.");
    await assertNoSalesOrder(po.id, "deleted", transaction);
    await logPurchaseOrder(po, ACTIVITY_ACTIONS.PO_DELETED, "deleted", userId, transaction);
    await ClientDocument.destroy({ where: { purchaseOrderId: po.id }, transaction });
    await ClientPurchaseOrderItem.destroy({ where: { purchaseOrderId: po.id }, transaction });
    await po.destroy({ transaction });
    return po.poCode;
  });

/** The PO of a quotation, if any (source PROJECT: quotations.id, DIRECT: direct_quotations.id). */
const findByQuotation = (source, quotationId, transaction) =>
  ClientPurchaseOrder.findOne({
    where: quotationWhere(sourceOf(source), quotationId),
    attributes: ["id", "poCode", "clientId"],
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });

exports.httpError = httpError;
// Quotation-line helpers, used by the sales order service: a sales order is now made straight from the
// accepted quotation (it holds the client's PO details itself; no new PO records are created).
exports.createInTransaction = createInTransaction;
exports.updateInTransaction = updateInTransaction;
exports.findByQuotation = findByQuotation;
exports.discountShare = discountShare;
exports.sourceOf = sourceOf;
exports.SOURCE_DIRECT = SOURCE_DIRECT;
exports.loadQuotation = loadQuotation;
exports.linesOf = linesOf;
exports.buildLines = buildLines;
exports.calculateLine = calculateLine;
exports.lineKeyOf = lineKeyOf;
exports.orderTotalsOf = totalsOf;
exports.quotationDeliveryLocation = quotationDeliveryLocation;
