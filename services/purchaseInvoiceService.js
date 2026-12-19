const { Op } = require("sequelize");
const {
  sequelize,
  Company,
  Supplier,
  PurchaseOrder,
  PurchaseOrderItem,
  Grn,
  GrnItem,
  PurchaseInvoice,
  PurchaseInvoiceItem,
  DebitNote,
  ActivityLog,
} = require("../models");
const { httpError } = require("../utils/httpError");
const { toDataUrl } = require("../utils/getBase64File");
const {
  round2,
  round3,
  round4,
  resolveCompanyStateCode,
  resolveSupplierStateCode,
  isIntraStateSupply,
  calculateDocumentTotals,
} = require("../utils/gstCalc");
const documentNumberService = require("./documentNumberService");
const inventorySettingsService = require("./inventorySettingsService");
const { logActivity } = require("./activityLogService");

const attachPayables = (invJson) => {
  const debitNotes = invJson.debitNotes || [];
  const debitNoteTotal = round2(
    debitNotes.filter((d) => d.status === "SUBMITTED").reduce((s, d) => s + Number(d.total || 0), 0)
  );
  const netPayable = Math.max(0, round2(Number(invJson.grandTotal || 0) - debitNoteTotal));
  return { ...invJson, debitNoteTotal, netPayable };
};

const listInvoices = async (
  companyId,
  { searchTerm = "", status, matchStatus, poId, page = 1, limit = 10, isAll = false } = {}
) => {
  const where = { companyId };
  if (status && status !== "all") where.status = status;
  if (matchStatus && matchStatus !== "all") where.matchStatus = matchStatus;
  if (poId) where.poId = Number(poId);
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { invoiceNumber: { [Op.like]: like } },
      { supplierInvoiceNo: { [Op.like]: like } },
      { "$supplier.name$": { [Op.like]: like } },
      { "$purchaseOrder.po_number$": { [Op.like]: like } },
    ];
  }

  const opts = {
    where,
    attributes: { exclude: ["document"] },
    include: [
      { association: "supplier", attributes: ["id", "supplierCode", "name"] },
      { association: "purchaseOrder", attributes: ["id", "poNumber", "status"] },
      { association: "debitNotes", attributes: ["id", "dnNumber", "total", "status"], required: false },
    ],
    order: [["createdAt", "DESC"], ["id", "DESC"]],
    distinct: true,
    subQuery: false,
  };
  if (!isAll) {
    opts.limit = Number(limit);
    opts.offset = (Number(page) - 1) * Number(limit);
  }

  const [{ rows, count }, countRows] = await Promise.all([
    PurchaseInvoice.findAndCountAll(opts),
    PurchaseInvoice.findAll({
      where: { companyId },
      attributes: ["status", [sequelize.fn("COUNT", sequelize.col("id")), "cnt"]],
      group: ["status"],
      raw: true,
    }),
  ]);

  const statusCounts = countRows.reduce((acc, r) => {
    acc[r.status] = Number(r.cnt);
    return acc;
  }, {});

  return {
    data: rows.map((r) => attachPayables(r.toJSON())),
    statusCounts,
    pagination: {
      totalRecords: count,
      totalPages: isAll ? (count > 0 ? 1 : 0) : Math.ceil(count / limit),
      currentPage: isAll ? 1 : page,
      itemsPerPage: isAll ? count : limit,
      isAll,
    },
  };
};

const getInvoiceById = async (companyId, id) => {
  const inv = await PurchaseInvoice.findOne({
    where: { id, companyId },
    include: [
      { association: "supplier" },
      { association: "purchaseOrder", include: [{ association: "items" }] },
      { association: "overrider", attributes: ["id", "name", "email"], required: false },
      { association: "creator", attributes: ["id", "name", "email"], required: false },
      {
        association: "items",
        include: [
          { association: "item", attributes: ["id", "itemCode", "productName", "unit", "hsnCode", "gstRate"] },
          { association: "poItem" },
          { association: "grnItem", include: [{ association: "grn", attributes: ["id", "grnNumber", "status"] }] },
        ],
      },
      { association: "debitNotes", required: false },
    ],
  });
  if (!inv) throw httpError(404, "Supplier Invoice not found.");

  const activities = await ActivityLog.findAll({
    where: { entityType: "purchase_invoice", entityId: inv.id },
    order: [["createdAt", "DESC"]],
  });

  const json = attachPayables(inv.toJSON());
  json.document = toDataUrl(json.document, json.documentContentType);
  json.activities = activities;
  return json;
};

/**
 * 3-Way Match Engine:
 * Compares each invoice line against its PO line and SUBMITTED GRN line.
 */
const runThreeWayMatch = async ({ companyId, po, lines, transaction }) => {
  const settings = await inventorySettingsService.getOrCreateSettings(companyId, { transaction });
  const qtyTolPct = Number(settings.qtyTolerancePercent || 0);
  const priceTolPct = Number(settings.priceTolerancePercent || 0);

  const poItems = await PurchaseOrderItem.findAll({ where: { poId: po.id }, transaction });
  const poItemById = new Map(poItems.map((i) => [i.id, i]));
  const poItemByItemId = new Map(poItems.map((i) => [i.itemId, i]));

  const grnItemIds = lines.map((l) => l.grnItemId).filter(Boolean).map(Number);
  const grnItems = grnItemIds.length
    ? await GrnItem.findAll({
        where: { id: { [Op.in]: grnItemIds } },
        include: [{ association: "grn", where: { companyId, poId: po.id }, required: true }],
        transaction,
      })
    : [];
  const grnItemById = new Map(grnItems.map((g) => [g.id, g]));

  // Also gather all submitted GRN items for this PO in case grnItemId wasn't explicitly passed
  const allPoGrnItems = await GrnItem.findAll({
    include: [{ association: "grn", where: { companyId, poId: po.id, status: "SUBMITTED" }, required: true }],
    transaction,
  });

  const mismatchReasons = [];
  const lineResults = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const lineReasons = [];
    const itemId = Number(line.itemId);
    const billedQty = round3(line.billedQty);
    const rate = round4(line.rate);

    let grnItem = line.grnItemId ? grnItemById.get(Number(line.grnItemId)) : null;
    const poItem =
      (line.poItemId ? poItemById.get(Number(line.poItemId)) : null) ||
      (grnItem ? poItemById.get(grnItem.poItemId) : null) ||
      poItemByItemId.get(itemId);

    if (!poItem || poItem.itemId !== itemId) {
      lineReasons.push({
        code: "ITEM_NOT_IN_PO",
        message: `Item #${itemId} does not exist on PO ${po.poNumber}.`,
      });
    }

    if (!grnItem) {
      // Try finding a submitted GRN item for that poItem if single GRN exists
      const candidates = poItem ? allPoGrnItems.filter((g) => g.poItemId === poItem.id) : [];
      if (candidates.length === 1) {
        grnItem = candidates[0];
        line.grnItemId = grnItem.id;
      }
    }

    if (!grnItem || grnItem.grn?.status !== "SUBMITTED") {
      lineReasons.push({
        code: "NO_RECEIPT",
        message: "No SUBMITTED GRN line found for this invoice line.",
      });
    } else {
      const remainingAccepted = Math.max(0, round3(Number(grnItem.acceptedQty) - Number(grnItem.billedQty)));
      const maxQty = round3(remainingAccepted * (1 + qtyTolPct / 100));
      if (billedQty > maxQty + 0.0001) {
        lineReasons.push({
          code: "QTY_OVER_GRN",
          message: `Billed qty (${billedQty}) exceeds accepted unbilled GRN qty (${remainingAccepted})${
            qtyTolPct > 0 ? ` + ${qtyTolPct}% tolerance` : ""
          }.`,
        });
      }
    }

    if (poItem) {
      const poRate = round4(
        Number(poItem.rate || 0) * (1 - Number(poItem.discountPercent || 0) / 100)
      );
      const maxRate = round4(poRate * (1 + priceTolPct / 100));
      if (rate > maxRate + 0.0001) {
        lineReasons.push({
          code: "RATE_OVER_PO",
          message: `Billed rate (${rate}) exceeds net PO rate (${poRate})${
            priceTolPct > 0 ? ` + ${priceTolPct}% tolerance` : ""
          }.`,
        });
      }
    }

    if (lineReasons.length > 0) {
      mismatchReasons.push({ lineIndex: idx, itemId, reasons: lineReasons });
    }
    lineResults.push({
      itemId,
      poItemId: poItem?.id || null,
      grnItemId: grnItem?.id || null,
      matched: lineReasons.length === 0,
      reasons: lineReasons,
    });
  }

  return {
    matchStatus: mismatchReasons.length === 0 ? "MATCHED" : "MISMATCH",
    matchNotes: mismatchReasons,
    lineResults,
  };
};

const prepareInvoiceLinesAndTotals = async ({ companyId, po, supplier, items, transaction }) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, "Add at least one invoice line.");
  }

  const company = await Company.findByPk(companyId, { attributes: ["id", "state"], transaction });
  const companyStateCode = await resolveCompanyStateCode(company, { transaction });
  const supplierStateCode = resolveSupplierStateCode(supplier);
  const intraState = isIntraStateSupply(companyStateCode, supplierStateCode);

  const poItems = await PurchaseOrderItem.findAll({ where: { poId: po.id }, transaction });
  const poItemById = new Map(poItems.map((i) => [i.id, i]));
  const poItemByItemId = new Map(poItems.map((i) => [i.itemId, i]));

  const rawLines = items.map((l) => {
    const billedQty = round3(l.billedQty ?? l.qty);
    const rate = round4(l.rate);
    if (!(billedQty > 0)) throw httpError(400, "Billed quantity must be greater than zero.");
    if (rate < 0) throw httpError(400, "Rate cannot be negative.");

    const poItem = (l.poItemId ? poItemById.get(Number(l.poItemId)) : null) || poItemByItemId.get(Number(l.itemId));
    const gstRate = round2(l.gstRate !== undefined && l.gstRate !== null ? l.gstRate : poItem?.gstRate ?? 0);

    return {
      itemId: Number(l.itemId),
      poItemId: l.poItemId ? Number(l.poItemId) : poItem?.id || null,
      grnItemId: l.grnItemId ? Number(l.grnItemId) : null,
      billedQty,
      qty: billedQty,
      rate,
      discountPercent: 0,
      gstRate,
    };
  });

  const calc = calculateDocumentTotals(rawLines, { isIntraState: intraState });
  const match = await runThreeWayMatch({ companyId, po, lines: calc.lines, transaction });

  return { calc, match };
};

const createInvoice = async (companyId, data, file, user) =>
  sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id: data.poId, companyId },
      transaction,
    });
    if (!po) throw httpError(404, "Purchase Order not found.");
    if (!["APPROVED", "PARTIALLY_RECEIVED", "FULLY_RECEIVED", "CLOSED"].includes(po.status)) {
      throw httpError(409, `Cannot create invoice for PO in ${po.status} status.`);
    }

    const supplier = await Supplier.findByPk(po.supplierId, { transaction });
    if (!supplier) throw httpError(400, "Supplier not found.");

    const supplierInvoiceNo = String(data.supplierInvoiceNo).trim();
    const dup = await PurchaseInvoice.findOne({
      where: { companyId, supplierId: supplier.id, supplierInvoiceNo },
      transaction,
    });
    if (dup) {
      throw httpError(
        409,
        `Duplicate supplier invoice number "${supplierInvoiceNo}" for ${supplier.name} (${dup.invoiceNumber}).`
      );
    }

    const { calc, match } = await prepareInvoiceLinesAndTotals({
      companyId,
      po,
      supplier,
      items: data.items,
      transaction,
    });

    const invoiceNumber = await documentNumberService.next("PINV", companyId, transaction);
    const status = match.matchStatus === "MATCHED" ? "DRAFT" : "ON_HOLD";

    const inv = await PurchaseInvoice.create(
      {
        companyId,
        invoiceNumber,
        supplierId: supplier.id,
        poId: po.id,
        supplierInvoiceNo,
        supplierInvoiceDate: data.supplierInvoiceDate || documentNumberService.todayIST(),
        dueDate: data.dueDate || null,
        status,
        matchStatus: match.matchStatus,
        matchNotes: match.matchNotes,
        isIntraState: calc.isIntraState,
        subtotal: calc.subtotal,
        discountTotal: calc.discountTotal,
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        roundOff: calc.roundOff,
        grandTotal: calc.grandTotal,
        document: file ? file.buffer : null,
        documentContentType: file ? file.mimetype : null,
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await PurchaseInvoiceItem.bulkCreate(
      calc.lines.map((l) => ({
        invoiceId: inv.id,
        grnItemId: l.grnItemId,
        poItemId: l.poItemId,
        itemId: l.itemId,
        billedQty: l.billedQty,
        rate: l.rate,
        gstRate: l.gstRate,
        taxableAmount: l.taxableAmount,
        cgstAmount: l.cgstAmount,
        sgstAmount: l.sgstAmount,
        igstAmount: l.igstAmount,
        lineTotal: l.lineTotal,
      })),
      { transaction }
    );

    await logActivity({
      entityType: "purchase_invoice",
      entityId: inv.id,
      action: "CREATED",
      details: `Supplier Invoice ${invoiceNumber} (${supplierInvoiceNo}) created — 3-way match: ${match.matchStatus}`,
      user,
      transaction,
    });

    return inv.id;
  });

const updateInvoice = async (companyId, id, data, file, user) =>
  sequelize.transaction(async (transaction) => {
    const inv = await PurchaseInvoice.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!inv) throw httpError(404, "Supplier Invoice not found.");
    if (!["DRAFT", "ON_HOLD"].includes(inv.status)) {
      throw httpError(409, `Invoice in ${inv.status} status cannot be edited.`);
    }

    const po = await PurchaseOrder.findOne({ where: { id: inv.poId, companyId }, transaction });
    const supplier = await Supplier.findByPk(inv.supplierId, { transaction });

    if (data.supplierInvoiceNo !== undefined) {
      const sInvNo = String(data.supplierInvoiceNo).trim();
      const dup = await PurchaseInvoice.findOne({
        where: { companyId, supplierId: inv.supplierId, supplierInvoiceNo: sInvNo, id: { [Op.ne]: inv.id } },
        transaction,
      });
      if (dup) throw httpError(409, `Duplicate supplier invoice number "${sInvNo}" for this supplier.`);
      inv.supplierInvoiceNo = sInvNo;
    }
    if (data.supplierInvoiceDate !== undefined) inv.supplierInvoiceDate = data.supplierInvoiceDate;
    if (data.dueDate !== undefined) inv.dueDate = data.dueDate || null;
    if (file) {
      inv.document = file.buffer;
      inv.documentContentType = file.mimetype;
    }

    if (Array.isArray(data.items)) {
      const { calc, match } = await prepareInvoiceLinesAndTotals({
        companyId,
        po,
        supplier,
        items: data.items,
        transaction,
      });
      await PurchaseInvoiceItem.destroy({ where: { invoiceId: inv.id }, transaction });
      await PurchaseInvoiceItem.bulkCreate(
        calc.lines.map((l) => ({
          invoiceId: inv.id,
          grnItemId: l.grnItemId,
          poItemId: l.poItemId,
          itemId: l.itemId,
          billedQty: l.billedQty,
          rate: l.rate,
          gstRate: l.gstRate,
          taxableAmount: l.taxableAmount,
          cgstAmount: l.cgstAmount,
          sgstAmount: l.sgstAmount,
          igstAmount: l.igstAmount,
          lineTotal: l.lineTotal,
        })),
        { transaction }
      );
      inv.isIntraState = calc.isIntraState;
      inv.subtotal = calc.subtotal;
      inv.discountTotal = calc.discountTotal;
      inv.taxableTotal = calc.taxableTotal;
      inv.cgstTotal = calc.cgstTotal;
      inv.sgstTotal = calc.sgstTotal;
      inv.igstTotal = calc.igstTotal;
      inv.roundOff = calc.roundOff;
      inv.grandTotal = calc.grandTotal;
      inv.matchStatus = match.matchStatus;
      inv.matchNotes = match.matchNotes;
      inv.status = match.matchStatus === "MATCHED" ? "DRAFT" : "ON_HOLD";
    }

    inv.updatedBy = user.id;
    await inv.save({ transaction });

    await logActivity({
      entityType: "purchase_invoice",
      entityId: inv.id,
      action: "UPDATED",
      details: `Invoice ${inv.invoiceNumber} updated — 3-way match: ${inv.matchStatus}`,
      user,
      transaction,
    });

    return inv.id;
  });

const rematchInvoice = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const inv = await PurchaseInvoice.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!inv) throw httpError(404, "Supplier Invoice not found.");
    if (!["DRAFT", "ON_HOLD"].includes(inv.status)) {
      throw httpError(409, "Only DRAFT or ON_HOLD invoices can be re-matched.");
    }

    const po = await PurchaseOrder.findOne({ where: { id: inv.poId, companyId }, transaction });
    const invItems = await PurchaseInvoiceItem.findAll({ where: { invoiceId: inv.id }, transaction });
    const match = await runThreeWayMatch({ companyId, po, lines: invItems, transaction });

    inv.matchStatus = match.matchStatus;
    inv.matchNotes = match.matchNotes;
    inv.status = match.matchStatus === "MATCHED" ? "DRAFT" : "ON_HOLD";
    inv.updatedBy = user.id;
    await inv.save({ transaction });

    return inv.id;
  });

const applyBilledQuantities = async ({ invItems, deltaSign, transaction }) => {
  for (const line of invItems) {
    const qtyDelta = round3(deltaSign * Number(line.billedQty));
    if (line.grnItemId) {
      const gi = await GrnItem.findByPk(line.grnItemId, { transaction, lock: transaction.LOCK.UPDATE });
      if (gi) {
        gi.billedQty = Math.max(0, round3(Number(gi.billedQty) + qtyDelta));
        await gi.save({ transaction });
      }
    }
    if (line.poItemId) {
      const pi = await PurchaseOrderItem.findByPk(line.poItemId, { transaction, lock: transaction.LOCK.UPDATE });
      if (pi) {
        pi.billedQty = Math.max(0, round3(Number(pi.billedQty) + qtyDelta));
        await pi.save({ transaction });
      }
    }
  }
};

const approveInvoice = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const inv = await PurchaseInvoice.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!inv) throw httpError(404, "Supplier Invoice not found.");
    if (inv.status === "APPROVED") throw httpError(409, "Invoice is already approved.");
    if (inv.status === "CANCELLED") throw httpError(409, "Cancelled invoice cannot be approved.");

    const po = await PurchaseOrder.findOne({ where: { id: inv.poId, companyId }, transaction });
    const invItems = await PurchaseInvoiceItem.findAll({
      where: { invoiceId: inv.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    const match = await runThreeWayMatch({ companyId, po, lines: invItems, transaction });
    inv.matchStatus = match.matchStatus;
    inv.matchNotes = match.matchNotes;

    if (match.matchStatus !== "MATCHED") {
      inv.status = "ON_HOLD";
      inv.updatedBy = user.id;
      await inv.save({ transaction });
      throw httpError(
        409,
        "Invoice placed ON HOLD due to 3-way match mismatch. Correct quantities/rates or use Admin override."
      );
    }

    await applyBilledQuantities({ invItems, deltaSign: 1, transaction });

    inv.status = "APPROVED";
    inv.updatedBy = user.id;
    await inv.save({ transaction });

    await logActivity({
      entityType: "purchase_invoice",
      entityId: inv.id,
      action: "APPROVED",
      details: `Invoice ${inv.invoiceNumber} approved (3-way MATCHED, ₹${inv.grandTotal})`,
      user,
      transaction,
    });

    return inv.id;
  });

const overrideInvoice = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    if (!reason || !String(reason).trim()) {
      throw httpError(400, "Override reason is mandatory.");
    }

    const inv = await PurchaseInvoice.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!inv) throw httpError(404, "Supplier Invoice not found.");
    if (!["ON_HOLD", "DRAFT"].includes(inv.status)) {
      throw httpError(409, `Cannot override invoice in ${inv.status} status.`);
    }

    const invItems = await PurchaseInvoiceItem.findAll({
      where: { invoiceId: inv.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    await applyBilledQuantities({ invItems, deltaSign: 1, transaction });

    inv.status = "APPROVED";
    inv.overrideBy = user.id;
    inv.overrideReason = String(reason).trim().slice(0, 500);
    inv.updatedBy = user.id;
    await inv.save({ transaction });

    await logActivity({
      entityType: "purchase_invoice",
      entityId: inv.id,
      action: "OVERRIDDEN",
      details: `Invoice ${inv.invoiceNumber} Admin-overridden & approved: ${inv.overrideReason}`,
      user,
      transaction,
    });

    return inv.id;
  });

const cancelInvoice = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const inv = await PurchaseInvoice.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!inv) throw httpError(404, "Supplier Invoice not found.");
    if (inv.status === "CANCELLED") throw httpError(409, "Invoice is already cancelled.");
    if (Number(inv.paidAmount) > 0) {
      throw httpError(409, "Cannot cancel an invoice that has payments recorded.");
    }

    const activeDns = await DebitNote.count({
      where: { purchaseInvoiceId: inv.id, status: { [Op.ne]: "CANCELLED" } },
      transaction,
    });
    if (activeDns > 0) {
      throw httpError(409, "Cancel linked Debit Note(s) before cancelling this invoice.");
    }

    if (inv.status === "APPROVED") {
      const invItems = await PurchaseInvoiceItem.findAll({
        where: { invoiceId: inv.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      await applyBilledQuantities({ invItems, deltaSign: -1, transaction });
    }

    inv.status = "CANCELLED";
    inv.cancelReason = reason ? String(reason).trim().slice(0, 500) : "Cancelled";
    inv.updatedBy = user.id;
    await inv.save({ transaction });

    await logActivity({
      entityType: "purchase_invoice",
      entityId: inv.id,
      action: "CANCELLED",
      details: `Invoice ${inv.invoiceNumber} cancelled${inv.cancelReason ? `: ${inv.cancelReason}` : ""}`,
      user,
      transaction,
    });

    return inv.id;
  });

module.exports = {
  listInvoices,
  getInvoiceById,
  createInvoice,
  updateInvoice,
  rematchInvoice,
  approveInvoice,
  overrideInvoice,
  cancelInvoice,
};
