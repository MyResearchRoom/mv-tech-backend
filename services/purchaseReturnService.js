const { Op } = require("sequelize");
const {
  sequelize,
  PurchaseReturn,
  PurchaseReturnItem,
  Grn,
  GrnItem,
  PurchaseOrder,
  PurchaseOrderItem,
  StockLedgerEntry,
  StockReservation,
  ActivityLog,
} = require("../models");
const { httpError } = require("../utils/httpError");
const { round3 } = require("../utils/gstCalc");
const documentNumberService = require("./documentNumberService");
const stockLedgerService = require("./stockLedgerService");
const purchaseOrderService = require("./purchaseOrderService");
const { logActivity } = require("./activityLogService");

const listReturns = async (
  companyId,
  { searchTerm = "", status, grnId, page = 1, limit = 10, isAll = false } = {}
) => {
  const where = { companyId };
  if (status && status !== "all") where.status = status;
  if (grnId) where.grnId = Number(grnId);
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { returnNumber: { [Op.like]: like } },
      { reason: { [Op.like]: like } },
      { "$grn.grn_number$": { [Op.like]: like } },
      { "$supplier.name$": { [Op.like]: like } },
    ];
  }

  const opts = {
    where,
    include: [
      { association: "grn", attributes: ["id", "grnNumber", "poId"] },
      { association: "supplier", attributes: ["id", "supplierCode", "name"] },
      { association: "warehouse", attributes: ["id", "name", "code", "type"] },
      { association: "items", attributes: ["id", "qty", "rate", "sourceBucket", "replacementExpected"] },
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
    PurchaseReturn.findAndCountAll(opts),
    PurchaseReturn.findAll({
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

const getReturnById = async (companyId, id) => {
  const prt = await PurchaseReturn.findOne({
    where: { id, companyId },
    include: [
      { association: "grn", include: [{ association: "purchaseOrder", attributes: ["id", "poNumber", "status"] }] },
      { association: "supplier" },
      { association: "warehouse" },
      { association: "debitNote", attributes: ["id", "dnNumber", "total", "status"], required: false },
      { association: "creator", attributes: ["id", "name", "email"], required: false },
      {
        association: "items",
        include: [
          { association: "item", attributes: ["id", "itemCode", "productName", "unit", "hsnCode", "gstRate"] },
          { association: "grnItem" },
        ],
      },
    ],
  });
  if (!prt) throw httpError(404, "Purchase Return not found.");

  const [ledgerEntries, activities] = await Promise.all([
    StockLedgerEntry.findAll({
      where: { companyId, voucherType: "PURCHASE_RETURN", voucherId: prt.id },
      include: [
        { association: "item", attributes: ["id", "itemCode", "productName", "unit"] },
        { association: "warehouse", attributes: ["id", "name", "code", "type"] },
      ],
      order: [["id", "ASC"]],
    }),
    ActivityLog.findAll({
      where: { entityType: "purchase_return", entityId: prt.id },
      order: [["createdAt", "DESC"]],
    }),
  ]);

  return { ...prt.toJSON(), ledgerEntries, activities };
};

const createDraft = async (companyId, data, user) =>
  sequelize.transaction(async (transaction) => {
    const grn = await Grn.findOne({
      where: { id: data.grnId, companyId },
      include: [{ association: "items" }],
      transaction,
    });
    if (!grn) throw httpError(404, "GRN not found.");
    if (grn.status !== "SUBMITTED") {
      throw httpError(409, "Purchase Return can only be created against a SUBMITTED GRN.");
    }

    const grnItemsById = new Map(grn.items.map((i) => [i.id, i]));
    if (!Array.isArray(data.items) || data.items.length === 0) {
      throw httpError(400, "Add at least one return line.");
    }

    const lines = [];
    for (const row of data.items) {
      const grnItem = grnItemsById.get(Number(row.grnItemId));
      if (!grnItem) throw httpError(400, `GRN line #${row.grnItemId} does not belong to ${grn.grnNumber}.`);

      const qty = round3(row.qty);
      if (!(qty > 0)) throw httpError(400, "Return quantity must be greater than zero.");

      const bucket = row.sourceBucket || "REJECTED";
      const remainingRejected = round3(
        Number(grnItem.rejectedQty) - Number(grnItem.returnedFromRejectedQty)
      );
      if (bucket === "ACCEPTED" && Number(grnItem.rejectedQty) > 0 && remainingRejected <= 0) {
        throw httpError(
          409,
          `Accepted quantity cannot be returned for GRN line #${grnItem.id} because its rejected quantity has already been fully returned.`
        );
      }
      const maxReturnable =
        bucket === "REJECTED"
          ? remainingRejected
          : round3(Number(grnItem.acceptedQty) - Number(grnItem.returnedFromAcceptedQty));

      if (qty > maxReturnable + 0.0001) {
        throw httpError(
          400,
          `Return qty (${qty}) exceeds available ${bucket} qty (${maxReturnable}) on GRN line #${grnItem.id}.`
        );
      }

      lines.push({
        grnItemId: grnItem.id,
        itemId: grnItem.itemId,
        qty,
        rate: grnItem.rate,
        sourceBucket: bucket,
        replacementExpected: Boolean(row.replacementExpected),
      });
    }

    const firstBucket = lines[0].sourceBucket;
    const firstGrnItem = grnItemsById.get(lines[0].grnItemId);
    const warehouseId =
      data.warehouseId ||
      (firstBucket === "REJECTED" ? firstGrnItem.rejectedWarehouseId : firstGrnItem.acceptedWarehouseId);

    const returnNumber = await documentNumberService.next("PRT", companyId, transaction);

    const prt = await PurchaseReturn.create(
      {
        companyId,
        returnNumber,
        grnId: grn.id,
        supplierId: grn.supplierId,
        returnDate: data.returnDate || documentNumberService.todayIST(),
        warehouseId,
        reason: String(data.reason).trim().slice(0, 500),
        transporterVehicle: data.transporterVehicle ? String(data.transporterVehicle).trim() : null,
        status: "DRAFT",
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await PurchaseReturnItem.bulkCreate(
      lines.map((l) => ({ ...l, returnId: prt.id })),
      { transaction }
    );

    await logActivity({
      entityType: "purchase_return",
      entityId: prt.id,
      action: "CREATED",
      details: `Purchase Return ${returnNumber} draft created for GRN ${grn.grnNumber}`,
      user,
      transaction,
    });

    return prt.id;
  });

const submit = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const prt = await PurchaseReturn.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!prt) throw httpError(404, "Purchase Return not found.");
    if (prt.status !== "DRAFT") {
      throw httpError(409, `Purchase Return ${prt.returnNumber} is already ${prt.status}.`);
    }

    const grn = await Grn.findOne({
      where: { id: prt.grnId, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!grn || grn.status !== "SUBMITTED") {
      throw httpError(409, "Linked GRN is not SUBMITTED.");
    }

    const po = await PurchaseOrder.findOne({
      where: { id: grn.poId, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const [grnItems, poItems, returnItems] = await Promise.all([
      GrnItem.findAll({ where: { grnId: grn.id }, transaction, lock: transaction.LOCK.UPDATE }),
      PurchaseOrderItem.findAll({ where: { poId: po.id }, transaction, lock: transaction.LOCK.UPDATE }),
      PurchaseReturnItem.findAll({ where: { returnId: prt.id }, transaction, lock: transaction.LOCK.UPDATE }),
    ]);

    const grnItemsById = new Map(grnItems.map((i) => [i.id, i]));
    const poItemsById = new Map(poItems.map((i) => [i.id, i]));

    const ledgerEntries = [];
    for (const line of returnItems) {
      const grnItem = grnItemsById.get(line.grnItemId);
      if (!grnItem) throw httpError(400, "GRN item missing.");
      const poItem = poItemsById.get(grnItem.poItemId);
      if (!poItem) throw httpError(400, "PO item missing.");

      const qty = round3(line.qty);
      if (line.sourceBucket === "REJECTED") {
        const remaining = round3(Number(grnItem.rejectedQty) - Number(grnItem.returnedFromRejectedQty));
        if (qty > remaining + 0.0001) {
          throw httpError(409, `Return qty (${qty}) exceeds remaining REJECTED qty (${remaining}).`);
        }
        grnItem.returnedFromRejectedQty = round3(Number(grnItem.returnedFromRejectedQty) + qty);
      } else {
        const remainingRejected = round3(
          Number(grnItem.rejectedQty) - Number(grnItem.returnedFromRejectedQty)
        );
        if (Number(grnItem.rejectedQty) > 0 && remainingRejected <= 0) {
          throw httpError(
            409,
            `Accepted quantity cannot be returned for GRN line #${grnItem.id} because its rejected quantity has already been fully returned.`
          );
        }
        const remaining = round3(Number(grnItem.acceptedQty) - Number(grnItem.returnedFromAcceptedQty));
        if (qty > remaining + 0.0001) {
          throw httpError(409, `Return qty (${qty}) exceeds remaining ACCEPTED qty (${remaining}).`);
        }
        grnItem.returnedFromAcceptedQty = round3(Number(grnItem.returnedFromAcceptedQty) + qty);
        // Returning from ACCEPTED reduces acceptedQty on PO line
        poItem.acceptedQty = Math.max(0, round3(Number(poItem.acceptedQty) - qty));

        // Trim unfulfilled auto-reservation from this GRN if present
        if (StockReservation) {
          const autoResList = await StockReservation.findAll({
            where: {
              companyId,
              itemId: line.itemId,
              warehouseId: grnItem.acceptedWarehouseId,
              status: "ACTIVE",
              [Op.or]: [
                { sourceGrnId: grn.id },
                { remarks: { [Op.like]: `Auto-reserved from ${grn.grnNumber} (%` } },
              ],
            },
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          let toTrim = qty;
          for (const resRow of autoResList) {
            if (toTrim <= 0) break;
            const fulfilled = round3(resRow.fulfilledQty || 0);
            const unfulfilled = Math.max(0, round3(Number(resRow.qty) - fulfilled));
            const reduceBy = Math.min(unfulfilled, toTrim);
            if (reduceBy > 0) {
              resRow.qty = round3(Number(resRow.qty) - reduceBy);
              if (resRow.qty <= fulfilled + 0.0001) {
                resRow.status = fulfilled > 0 ? "FULFILLED" : "RELEASED";
              }
              resRow.updatedBy = user.id;
              await resRow.save({ transaction });
              toTrim = round3(toTrim - reduceBy);
            }
          }
        }
      }

      const warehouseId =
        line.sourceBucket === "REJECTED" ? grnItem.rejectedWarehouseId : grnItem.acceptedWarehouseId;

      ledgerEntries.push({
        itemId: line.itemId,
        warehouseId,
        postingDate: prt.returnDate,
        qtyChange: -qty,
        incomingRate: Number(line.rate),
        voucherType: "PURCHASE_RETURN",
        voucherId: prt.id,
        voucherItemId: line.id,
        voucherNo: prt.returnNumber,
        projectId: po.projectId,
        remarks: `Return to supplier (${line.sourceBucket}) via ${prt.returnNumber}`,
      });

      poItem.returnedQty = round3(Number(poItem.returnedQty) + qty);
      if (!line.replacementExpected) {
        poItem.closedShortQty = round3(Number(poItem.closedShortQty) + qty);
      }

      await grnItem.save({ transaction });
      await poItem.save({ transaction });
    }

    await stockLedgerService.postEntries({
      companyId,
      entries: ledgerEntries,
      transaction,
      createdBy: user.id,
    });

    await purchaseOrderService.recalculateStatus(po, transaction);

    prt.status = "SUBMITTED";
    prt.submittedAt = new Date();
    prt.updatedBy = user.id;
    await prt.save({ transaction });

    await logActivity({
      entityType: "purchase_return",
      entityId: prt.id,
      action: "SUBMITTED",
      details: `Purchase Return ${prt.returnNumber} submitted; PO ${po.poNumber} status ${po.status}`,
      user,
      transaction,
    });

    return prt.id;
  });

const cancel = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const prt = await PurchaseReturn.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!prt) throw httpError(404, "Purchase Return not found.");
    if (prt.status !== "SUBMITTED") {
      throw httpError(409, "Only SUBMITTED purchase returns can be cancelled.");
    }

    if (sequelize.models.DebitNote) {
      const dnCount = await sequelize.models.DebitNote.count({
        where: { purchaseReturnId: prt.id, status: { [Op.ne]: "CANCELLED" } },
        transaction,
      });
      if (dnCount > 0) {
        throw httpError(409, "Cannot cancel Purchase Return because an active Debit Note references it.");
      }
    }

    const grn = await Grn.findOne({ where: { id: prt.grnId, companyId }, transaction });
    const po = await PurchaseOrder.findOne({
      where: { id: grn.poId, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const [grnItems, poItems, returnItems] = await Promise.all([
      GrnItem.findAll({ where: { grnId: grn.id }, transaction, lock: transaction.LOCK.UPDATE }),
      PurchaseOrderItem.findAll({ where: { poId: po.id }, transaction, lock: transaction.LOCK.UPDATE }),
      PurchaseReturnItem.findAll({ where: { returnId: prt.id }, transaction, lock: transaction.LOCK.UPDATE }),
    ]);

    const grnItemsById = new Map(grnItems.map((i) => [i.id, i]));
    const poItemsById = new Map(poItems.map((i) => [i.id, i]));

    await stockLedgerService.reverseVoucher({
      companyId,
      voucherType: "PURCHASE_RETURN",
      voucherId: prt.id,
      reversalPostingDate: documentNumberService.todayIST(),
      remarks: `Purchase Return ${prt.returnNumber} cancelled${reason ? `: ${reason}` : ""}`,
      transaction,
      createdBy: user.id,
    });

    for (const line of returnItems) {
      const grnItem = grnItemsById.get(line.grnItemId);
      const poItem = grnItem ? poItemsById.get(grnItem.poItemId) : null;
      const qty = round3(line.qty);
      if (grnItem) {
        if (line.sourceBucket === "REJECTED") {
          grnItem.returnedFromRejectedQty = Math.max(0, round3(Number(grnItem.returnedFromRejectedQty) - qty));
        } else {
          grnItem.returnedFromAcceptedQty = Math.max(0, round3(Number(grnItem.returnedFromAcceptedQty) - qty));
          if (poItem) poItem.acceptedQty = round3(Number(poItem.acceptedQty) + qty);
        }
        await grnItem.save({ transaction });
      }
      if (poItem) {
        poItem.returnedQty = Math.max(0, round3(Number(poItem.returnedQty) - qty));
        if (!line.replacementExpected) {
          poItem.closedShortQty = Math.max(0, round3(Number(poItem.closedShortQty) - qty));
        }
        await poItem.save({ transaction });
      }
    }

    await purchaseOrderService.recalculateStatus(po, transaction);

    prt.status = "CANCELLED";
    prt.cancelledAt = new Date();
    prt.cancelReason = reason ? String(reason).trim().slice(0, 500) : "Cancelled by Admin";
    prt.updatedBy = user.id;
    await prt.save({ transaction });

    await logActivity({
      entityType: "purchase_return",
      entityId: prt.id,
      action: "CANCELLED",
      details: `Purchase Return ${prt.returnNumber} cancelled: ${prt.cancelReason}`,
      user,
      transaction,
    });

    return prt.id;
  });

module.exports = {
  listReturns,
  getReturnById,
  createDraft,
  submit,
  cancel,
};
