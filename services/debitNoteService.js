const { Op } = require("sequelize");
const {
  sequelize,
  DebitNote,
  DebitNoteItem,
  PurchaseInvoice,
  PurchaseReturn,
  MasterList,
  ActivityLog,
} = require("../models");
const { httpError } = require("../utils/httpError");
const { round2, round3, round4, calculateDocumentTotals } = require("../utils/gstCalc");
const documentNumberService = require("./documentNumberService");
const { logActivity } = require("./activityLogService");

const listDebitNotes = async (
  companyId,
  { searchTerm = "", status, purchaseInvoiceId, page = 1, limit = 10, isAll = false } = {}
) => {
  const where = { companyId };
  if (status && status !== "all") where.status = status;
  if (purchaseInvoiceId) where.purchaseInvoiceId = Number(purchaseInvoiceId);
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { dnNumber: { [Op.like]: like } },
      { reason: { [Op.like]: like } },
      { "$supplier.name$": { [Op.like]: like } },
      { "$purchaseInvoice.invoice_number$": { [Op.like]: like } },
    ];
  }

  const opts = {
    where,
    include: [
      { association: "supplier", attributes: ["id", "supplierCode", "name"] },
      { association: "purchaseInvoice", attributes: ["id", "invoiceNumber", "supplierInvoiceNo", "grandTotal"] },
      { association: "purchaseReturn", attributes: ["id", "returnNumber"], required: false },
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
    DebitNote.findAndCountAll(opts),
    DebitNote.findAll({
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
    data: rows,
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

const getDebitNoteById = async (companyId, id) => {
  const dn = await DebitNote.findOne({
    where: { id, companyId },
    include: [
      { association: "supplier" },
      { association: "purchaseInvoice", attributes: ["id", "invoiceNumber", "supplierInvoiceNo", "grandTotal", "status"] },
      { association: "purchaseReturn", attributes: ["id", "returnNumber", "returnDate", "status"], required: false },
      { association: "creator", attributes: ["id", "name", "email"], required: false },
      {
        association: "items",
        include: [{ association: "item", attributes: ["id", "itemCode", "productName", "unit", "hsnCode"] }],
      },
    ],
  });
  if (!dn) throw httpError(404, "Debit Note not found.");

  const activities = await ActivityLog.findAll({
    where: { entityType: "debit_note", entityId: dn.id },
    order: [["createdAt", "DESC"]],
  });

  return { ...dn.toJSON(), activities };
};

const createDebitNote = async (companyId, data, user) =>
  sequelize.transaction(async (transaction) => {
    const invoice = await PurchaseInvoice.findOne({
      where: { id: data.purchaseInvoiceId, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!invoice) throw httpError(404, "Purchase Invoice not found.");
    if (invoice.status !== "APPROVED") {
      throw httpError(409, "Debit Note can only be created against an APPROVED Supplier Invoice.");
    }

    let purchaseReturn = null;
    if (data.purchaseReturnId) {
      purchaseReturn = await PurchaseReturn.findOne({
        where: { id: data.purchaseReturnId, companyId },
        transaction,
      });
      if (!purchaseReturn) throw httpError(404, "Purchase Return not found.");
      if (purchaseReturn.status !== "SUBMITTED") {
        throw httpError(409, "Linked Purchase Return must be SUBMITTED.");
      }
      if (purchaseReturn.supplierId !== invoice.supplierId) {
        throw httpError(400, "Purchase Return supplier does not match Invoice supplier.");
      }
    }

    if (!Array.isArray(data.items) || data.items.length === 0) {
      throw httpError(400, "At least one Debit Note line item is required.");
    }

    const itemIds = [...new Set(data.items.map((l) => Number(l.itemId)))];
    const masterItems = await MasterList.findAll({
      where: { id: { [Op.in]: itemIds } },
      attributes: ["id", "productName", "gstRate"],
      transaction,
    });
    const byId = new Map(masterItems.map((m) => [m.id, m]));

    const rawLines = data.items.map((l) => {
      const itemId = Number(l.itemId);
      const m = byId.get(itemId);
      if (!m) throw httpError(400, `Item #${itemId} not found.`);
      const qty = round3(l.qty);
      const rate = round4(l.rate);
      const gstRate = round2(l.gstRate !== undefined && l.gstRate !== null ? l.gstRate : m.gstRate ?? 0);
      if (!(qty > 0)) throw httpError(400, "Debit note line quantity must be > 0.");
      if (rate < 0) throw httpError(400, "Debit note line rate cannot be negative.");
      return { itemId, qty, rate, discountPercent: 0, gstRate };
    });

    const calc = calculateDocumentTotals(rawLines, { isIntraState: Boolean(invoice.isIntraState) });

    // Check total against invoice total minus existing non-cancelled debit notes
    const existingDns = await DebitNote.findAll({
      where: { purchaseInvoiceId: invoice.id, status: { [Op.ne]: "CANCELLED" } },
      attributes: ["total"],
      transaction,
    });
    const existingTotal = round2(existingDns.reduce((s, d) => s + Number(d.total || 0), 0));
    const remainingCapacity = round2(Number(invoice.grandTotal) - existingTotal);
    if (calc.grandTotal > remainingCapacity + 0.01) {
      throw httpError(
        409,
        `Debit note total (${calc.grandTotal}) exceeds remaining invoice payable (${remainingCapacity}).`
      );
    }

    const dnNumber = await documentNumberService.next("DN", companyId, transaction);

    const dn = await DebitNote.create(
      {
        companyId,
        dnNumber,
        purchaseInvoiceId: invoice.id,
        purchaseReturnId: purchaseReturn ? purchaseReturn.id : null,
        supplierId: invoice.supplierId,
        date: data.date || documentNumberService.todayIST(),
        reason: String(data.reason).trim().slice(0, 500),
        isIntraState: Boolean(invoice.isIntraState),
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        roundOff: calc.roundOff,
        total: calc.grandTotal,
        status: "DRAFT",
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await DebitNoteItem.bulkCreate(
      calc.lines.map((l) => ({
        debitNoteId: dn.id,
        itemId: l.itemId,
        qty: l.qty,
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

    if (purchaseReturn && !purchaseReturn.debitNoteId) {
      purchaseReturn.debitNoteId = dn.id;
      await purchaseReturn.save({ transaction });
    }

    await logActivity({
      entityType: "debit_note",
      entityId: dn.id,
      action: "CREATED",
      details: `Debit Note ${dnNumber} created for Invoice ${invoice.invoiceNumber} (₹${calc.grandTotal})`,
      user,
      transaction,
    });

    return dn.id;
  });

const submitDebitNote = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const dn = await DebitNote.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!dn) throw httpError(404, "Debit Note not found.");
    if (dn.status !== "DRAFT") {
      throw httpError(409, `Debit Note ${dn.dnNumber} is already ${dn.status}.`);
    }

    // Re-check capacity against invoice
    const invoice = await PurchaseInvoice.findOne({
      where: { id: dn.purchaseInvoiceId, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const otherSubmitted = await DebitNote.findAll({
      where: {
        purchaseInvoiceId: invoice.id,
        status: "SUBMITTED",
        id: { [Op.ne]: dn.id },
      },
      attributes: ["total"],
      transaction,
    });
    const submittedSum = round2(otherSubmitted.reduce((s, d) => s + Number(d.total || 0), 0));
    if (round2(submittedSum + Number(dn.total)) > Number(invoice.grandTotal) + 0.01) {
      throw httpError(409, "Submitted debit notes would exceed invoice grand total.");
    }

    // Debit Note NEVER moves stock; it only adjusts payable.
    dn.status = "SUBMITTED";
    dn.updatedBy = user.id;
    await dn.save({ transaction });

    await logActivity({
      entityType: "debit_note",
      entityId: dn.id,
      action: "SUBMITTED",
      details: `Debit Note ${dn.dnNumber} submitted (payable adjustment ₹${dn.total}, no stock movement)`,
      user,
      transaction,
    });

    return dn.id;
  });

const cancelDebitNote = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const dn = await DebitNote.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!dn) throw httpError(404, "Debit Note not found.");
    if (dn.status === "CANCELLED") {
      throw httpError(409, "Debit Note is already cancelled.");
    }

    dn.status = "CANCELLED";
    dn.cancelReason = reason ? String(reason).trim().slice(0, 500) : "Cancelled";
    dn.updatedBy = user.id;
    await dn.save({ transaction });

    await logActivity({
      entityType: "debit_note",
      entityId: dn.id,
      action: "CANCELLED",
      details: `Debit Note ${dn.dnNumber} cancelled${dn.cancelReason ? `: ${dn.cancelReason}` : ""}`,
      user,
      transaction,
    });

    return dn.id;
  });

module.exports = {
  listDebitNotes,
  getDebitNoteById,
  createDebitNote,
  submitDebitNote,
  cancelDebitNote,
};
