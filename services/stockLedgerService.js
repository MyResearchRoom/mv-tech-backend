const { Op, QueryTypes } = require("sequelize");
const {
  sequelize,
  StockLedgerEntry,
  StockBalance,
  StockReservation,
  MasterList,
  Warehouse,
} = require("../models");
const { httpError } = require("../utils/httpError");
const { round2, round3, round4 } = require("../utils/gstCalc");
const { getOrCreateSettings } = require("./inventorySettingsService");
const { todayIST } = require("./documentNumberService");

/**
 * Locks (or lazily creates then locks) a stock_balances row inside an active transaction.
 */
const lockBalanceRow = async ({ companyId, itemId, warehouseId, transaction }) => {
  let balance = await StockBalance.findOne({
    where: { companyId, itemId, warehouseId },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!balance) {
    try {
      balance = await StockBalance.create(
        { companyId, itemId, warehouseId, qty: 0, avgRate: 0, stockValue: 0 },
        { transaction }
      );
      balance = await StockBalance.findByPk(balance.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
    } catch (error) {
      if (error.name === "SequelizeUniqueConstraintError") {
        balance = await StockBalance.findOne({
          where: { companyId, itemId, warehouseId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
      } else {
        throw error;
      }
    }
  }
  return balance;
};

/**
 * The ONLY code path allowed to write to stock_ledger_entries and stock_balances.
 * Runs inside the caller's Sequelize transaction.
 */
const postEntries = async ({ companyId, entries, transaction, createdBy = null }) => {
  if (!transaction) {
    throw new Error("stockLedgerService.postEntries requires an active Sequelize transaction.");
  }
  if (!Array.isArray(entries) || entries.length === 0) return [];

  const settings = await getOrCreateSettings(companyId, { transaction, userId: createdBy });
  const allowNegative = Boolean(settings.allowNegativeStock);
  const postedRows = [];
  const postedAt = new Date();

  for (const entry of entries) {
    const qtyDelta = round3(entry.qtyChange);
    if (qtyDelta === 0) continue;

    const balance = await lockBalanceRow({
      companyId,
      itemId: entry.itemId,
      warehouseId: entry.warehouseId,
      transaction,
    });

    const oldQty = Number(balance.qty) || 0;
    const oldAvg = Number(balance.avgRate) || 0;
    const oldVal = Number(balance.stockValue) || 0;
    const newQty = round3(oldQty + qtyDelta);

    if (newQty < 0 && !allowNegative) {
      const [item, wh] = await Promise.all([
        MasterList.findByPk(entry.itemId, { attributes: ["itemCode", "productName"], transaction }),
        Warehouse.findByPk(entry.warehouseId, { attributes: ["name", "code"], transaction }),
      ]);
      const itemLabel = item ? `${item.productName} (${item.itemCode})` : `Item #${entry.itemId}`;
      const whLabel = wh ? `${wh.name} (${wh.code})` : `Warehouse #${entry.warehouseId}`;
      throw httpError(
        409,
        `Insufficient stock for ${itemLabel} in ${whLabel}: available ${oldQty}, required ${Math.abs(qtyDelta)}.`
      );
    }

    let effectiveRate;
    let valueChange;
    let newVal;
    let newAvg;

    if (qtyDelta > 0 && !entry.isCancellation) {
      // Weighted-average inbound valuation
      effectiveRate = round4(entry.incomingRate ?? 0);
      valueChange = round2(qtyDelta * effectiveRate);
      newVal = round2(oldVal + valueChange);
      newAvg = newQty > 0 ? round4(newVal / newQty) : effectiveRate;
    } else {
      // Outbound (or cancellation): use explicit rate for Purchase Return / cancellation, otherwise current avg
      const hasExplicitRate =
        (entry.voucherType === "PURCHASE_RETURN" || entry.isCancellation) &&
        entry.incomingRate !== undefined &&
        entry.incomingRate !== null;
      effectiveRate = hasExplicitRate ? round4(entry.incomingRate) : oldAvg;
      valueChange = round2(qtyDelta * effectiveRate);
      if (newQty === 0) {
        newVal = 0;
        valueChange = round2(-oldVal);
        newAvg = 0;
      } else {
        newVal = round2(oldVal + valueChange);
        newAvg = newQty > 0 ? round4(newVal / newQty) : effectiveRate;
      }
    }

    const ledgerRow = await StockLedgerEntry.create(
      {
        companyId,
        itemId: entry.itemId,
        warehouseId: entry.warehouseId,
        postingDate: entry.postingDate || todayIST(),
        postedAt,
        qtyChange: qtyDelta,
        balanceQtyAfter: newQty,
        incomingRate: effectiveRate,
        valuationRate: newAvg,
        stockValueChange: valueChange,
        voucherType: entry.voucherType,
        voucherId: entry.voucherId,
        voucherItemId: entry.voucherItemId || null,
        voucherNo: entry.voucherNo || null,
        isCancellation: Boolean(entry.isCancellation),
        projectId: entry.projectId || null,
        remarks: entry.remarks || null,
        createdBy: createdBy ?? entry.createdBy ?? null,
      },
      { transaction }
    );

    balance.qty = newQty;
    balance.avgRate = newAvg;
    balance.stockValue = newVal;
    await balance.save({ transaction });

    postedRows.push(ledgerRow);
  }

  return postedRows;
};

/**
 * Posts opposite-sign immutable cancellation entries for a voucher. Never edits or deletes rows.
 */
const reverseVoucher = async ({
  companyId,
  voucherType,
  voucherId,
  reversalPostingDate,
  remarks,
  transaction,
  createdBy,
}) => {
  if (!transaction) {
    throw new Error("stockLedgerService.reverseVoucher requires an active Sequelize transaction.");
  }

  const existingCancellations = await StockLedgerEntry.count({
    where: { companyId, voucherType, voucherId, isCancellation: true },
    transaction,
  });
  if (existingCancellations > 0) {
    throw httpError(409, "Stock ledger entries for this voucher have already been reversed.");
  }

  const originalEntries = await StockLedgerEntry.findAll({
    where: { companyId, voucherType, voucherId, isCancellation: false },
    order: [["id", "ASC"]],
    transaction,
  });

  if (originalEntries.length === 0) return [];

  const reversalEntries = originalEntries.map((row) => ({
    itemId: row.itemId,
    warehouseId: row.warehouseId,
    postingDate: reversalPostingDate || todayIST(),
    qtyChange: round3(-Number(row.qtyChange)),
    incomingRate: Number(row.incomingRate),
    voucherType: row.voucherType,
    voucherId: row.voucherId,
    voucherItemId: row.voucherItemId,
    voucherNo: row.voucherNo,
    isCancellation: true,
    projectId: row.projectId,
    remarks: remarks || `Reversal of ${row.voucherNo || `${voucherType}#${voucherId}`}`,
  }));

  return postEntries({
    companyId,
    entries: reversalEntries,
    transaction,
    createdBy,
  });
};

const getSummaryKpis = async ({ companyId }) => {
  const [totalItemsRows, valRows, quarantineRows, itemTotals] = await Promise.all([
    sequelize.query(
      "SELECT COUNT(*) AS cnt FROM master_list WHERE is_stock_item = 1",
      { type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT COALESCE(SUM(sb.stock_value), 0) AS totalValue
       FROM stock_balances sb
       INNER JOIN warehouses w ON w.id = sb.warehouse_id
       WHERE sb.company_id = :companyId AND w.type <> 'REJECTED'`,
      { replacements: { companyId }, type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT COALESCE(SUM(sb.qty), 0) AS quarantinedQty
       FROM stock_balances sb
       INNER JOIN warehouses w ON w.id = sb.warehouse_id
       WHERE sb.company_id = :companyId AND w.type = 'REJECTED'`,
      { replacements: { companyId }, type: QueryTypes.SELECT }
    ),
    sequelize.query(
      `SELECT ml.id, ml.reorder_level AS reorderLevel,
              GREATEST(0, COALESCE(SUM(CASE WHEN w.type <> 'REJECTED' THEN sb.qty ELSE 0 END), 0) - COALESCE(sr.reserved_qty, 0)) AS availableQty
       FROM master_list ml
       LEFT JOIN stock_balances sb ON sb.item_id = ml.id AND sb.company_id = :companyId
       LEFT JOIN warehouses w ON w.id = sb.warehouse_id
       LEFT JOIN (
         SELECT item_id, SUM(qty - fulfilled_qty) AS reserved_qty
         FROM stock_reservations
         WHERE company_id = :companyId AND status = 'ACTIVE'
         GROUP BY item_id
       ) sr ON sr.item_id = ml.id
       WHERE ml.is_stock_item = 1
       GROUP BY ml.id, ml.reorder_level, sr.reserved_qty`,
      { replacements: { companyId }, type: QueryTypes.SELECT }
    ),
  ]);

  let lowStockCount = 0;
  let outOfStockCount = 0;
  for (const row of itemTotals) {
    const qty = Number(row.availableQty) || 0;
    const reorder = Number(row.reorderLevel) || 0;
    if (qty <= 0) outOfStockCount += 1;
    else if (reorder > 0 && qty <= reorder) lowStockCount += 1;
  }

  let pendingGrnPosCount = 0;
  if (sequelize.models.PurchaseOrder) {
    pendingGrnPosCount = await sequelize.models.PurchaseOrder.count({
      where: {
        companyId,
        status: { [Op.in]: ["APPROVED", "PARTIALLY_RECEIVED"] },
      },
    });
  }

  return {
    totalItems: Number(totalItemsRows[0]?.cnt || 0),
    totalStockValue: round2(valRows[0]?.totalValue || 0),
    lowStockCount,
    outOfStockCount,
    quarantinedQty: round3(quarantineRows[0]?.quarantinedQty || 0),
    pendingGrnPosCount,
  };
};

const getBalances = async ({
  companyId,
  searchTerm = "",
  warehouseId,
  category,
  stockStatus,
  page = 1,
  limit = 10,
  isAll = false,
}) => {
  const replacements = { companyId };
  const whereParts = ["ml.is_stock_item = 1"];
  const balanceJoinFilter = ["sb.item_id = ml.id", "sb.company_id = :companyId"];

  if (warehouseId) {
    balanceJoinFilter.push("sb.warehouse_id = :warehouseId");
    replacements.warehouseId = Number(warehouseId);
  }
  if (searchTerm) {
    whereParts.push(
      "(ml.itemCode LIKE :search OR ml.productName LIKE :search OR ml.brand LIKE :search OR ml.hsnCode LIKE :search)"
    );
    replacements.search = `%${searchTerm}%`;
  }
  if (category && category !== "all") {
    whereParts.push("ml.productCategory = :category");
    replacements.category = category;
  }

  let havingClause = "";
  if (stockStatus === "outOfStock") {
    havingClause = "HAVING availableQty <= 0";
  } else if (stockStatus === "lowStock") {
    havingClause = "HAVING availableQty > 0 AND ml.reorder_level > 0 AND availableQty <= ml.reorder_level";
  } else if (stockStatus === "inStock") {
    havingClause = "HAVING availableQty > 0 AND (ml.reorder_level = 0 OR availableQty > ml.reorder_level)";
  } else if (stockStatus === "quarantined") {
    havingClause = "HAVING quarantineQty > 0";
  }

  const baseSql = `
    FROM master_list ml
    LEFT JOIN stock_balances sb ON ${balanceJoinFilter.join(" AND ")}
    LEFT JOIN warehouses w ON w.id = sb.warehouse_id
    LEFT JOIN (
      SELECT item_id, SUM(qty - fulfilled_qty) AS reserved_qty
      FROM stock_reservations
      WHERE company_id = :companyId AND status = 'ACTIVE'
      ${warehouseId ? "AND warehouse_id = :warehouseId" : ""}
      GROUP BY item_id
    ) sr ON sr.item_id = ml.id
    WHERE ${whereParts.join(" AND ")}
    GROUP BY ml.id, sr.reserved_qty
    ${havingClause}
  `;

  const selectSql = `
    SELECT
      ml.id AS itemId,
      ml.itemCode,
      ml.productName,
      ml.brand,
      ml.modelNumber,
      ml.hsnCode,
      ml.productCategory,
      ml.unit,
      ml.gstRate,
      ml.reorder_level AS reorderLevel,
      ml.reorder_qty AS reorderQty,
      ml.default_purchase_rate AS defaultPurchaseRate,
      COALESCE(SUM(CASE WHEN w.type <> 'REJECTED' THEN sb.qty ELSE 0 END), 0) AS onHandQty,
      COALESCE(sr.reserved_qty, 0) AS reservedQty,
      GREATEST(0, COALESCE(SUM(CASE WHEN w.type <> 'REJECTED' THEN sb.qty ELSE 0 END), 0) - COALESCE(sr.reserved_qty, 0)) AS availableQty,
      COALESCE(SUM(CASE WHEN w.type = 'REJECTED' THEN sb.qty ELSE 0 END), 0) AS quarantineQty,
      COALESCE(SUM(CASE WHEN w.type <> 'REJECTED' THEN sb.stock_value ELSE 0 END), 0) AS stockValue
    ${baseSql}
    ORDER BY ml.productName ASC, ml.id ASC
    ${isAll ? "" : "LIMIT :limit OFFSET :offset"}
  `;

  const countSql = `SELECT COUNT(*) AS total FROM (SELECT ml.id ${baseSql}) AS grouped`;

  if (!isAll) {
    replacements.limit = Number(limit);
    replacements.offset = (Number(page) - 1) * Number(limit);
  }

  const [countRows, rows] = await Promise.all([
    sequelize.query(countSql, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(selectSql, { replacements, type: QueryTypes.SELECT }),
  ]);

  const totalRecords = Number(countRows[0]?.total || 0);
  const data = rows.map((row) => {
    const onHandQty = round3(row.onHandQty);
    const reservedQty = round3(row.reservedQty);
    const availableQty = round3(row.availableQty);
    const quarantineQty = round3(row.quarantineQty);
    const stockValue = round2(row.stockValue);
    const reorderLevel = round3(row.reorderLevel);
    const avgRate = onHandQty > 0 ? round4(stockValue / onHandQty) : 0;

    let status = "inStock";
    if (availableQty <= 0) status = "outOfStock";
    else if (reorderLevel > 0 && availableQty <= reorderLevel) status = "lowStock";

    return {
      ...row,
      onHandQty,
      reservedQty,
      availableQty,
      quarantineQty,
      avgRate,
      stockValue,
      reorderLevel,
      stockStatus: status,
    };
  });

  return {
    data,
    pagination: {
      totalRecords,
      totalPages: isAll ? (totalRecords > 0 ? 1 : 0) : Math.ceil(totalRecords / limit),
      currentPage: isAll ? 1 : page,
      itemsPerPage: isAll ? totalRecords : limit,
      isAll,
    },
  };
};

const getItemStock = async ({ companyId, itemId }) => {
  const item = await MasterList.findByPk(itemId);
  if (!item) throw httpError(404, "Item not found in Item Master.");

  const [balances, reservations, recentLedger] = await Promise.all([
    StockBalance.findAll({
      where: { companyId, itemId },
      include: [{ association: "warehouse", attributes: ["id", "name", "code", "type", "projectId"] }],
      order: [["id", "ASC"]],
    }),
    StockReservation.findAll({
      where: { companyId, itemId, status: "ACTIVE" },
      include: [
        { association: "warehouse", attributes: ["id", "name", "code", "type"] },
        { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]] },
      ],
      order: [["createdAt", "DESC"]],
    }),
    StockLedgerEntry.findAll({
      where: { companyId, itemId },
      include: [
        { association: "warehouse", attributes: ["id", "name", "code", "type"] },
        { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
        { association: "creator", attributes: ["id", "name"], required: false },
      ],
      order: [
        ["postedAt", "DESC"],
        ["id", "DESC"],
      ],
      limit: 25,
    }),
  ]);

  const onHandQty = round3(
    balances
      .filter((b) => b.warehouse?.type !== "REJECTED")
      .reduce((acc, b) => acc + Number(b.qty), 0)
  );
  const quarantineQty = round3(
    balances
      .filter((b) => b.warehouse?.type === "REJECTED")
      .reduce((acc, b) => acc + Number(b.qty), 0)
  );
  const reservedQty = round3(
    reservations.reduce((acc, r) => acc + Math.max(0, Number(r.qty) - Number(r.fulfilledQty)), 0)
  );
  const availableQty = round3(Math.max(0, onHandQty - reservedQty));
  const stockValue = round2(
    balances
      .filter((b) => b.warehouse?.type !== "REJECTED")
      .reduce((acc, b) => acc + Number(b.stockValue), 0)
  );

  return {
    item,
    summary: {
      onHandQty,
      reservedQty,
      availableQty,
      quarantineQty,
      stockValue,
      avgRate: onHandQty > 0 ? round4(stockValue / onHandQty) : 0,
    },
    warehouseBalances: balances,
    reservations,
    recentLedger,
  };
};

const getLedger = async ({
  companyId,
  itemId,
  warehouseId,
  voucherType,
  fromDate,
  toDate,
  searchTerm = "",
  page = 1,
  limit = 20,
  isAll = false,
}) => {
  const where = { companyId };
  if (itemId) where.itemId = Number(itemId);
  if (warehouseId) where.warehouseId = Number(warehouseId);
  if (voucherType && voucherType !== "all") where.voucherType = voucherType;

  if (fromDate || toDate) {
    where.postingDate = {};
    if (fromDate) where.postingDate[Op.gte] = fromDate;
    if (toDate) where.postingDate[Op.lte] = toDate;
  }

  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { voucherNo: { [Op.like]: like } },
      { remarks: { [Op.like]: like } },
      { "$item.productName$": { [Op.like]: like } },
      { "$item.itemCode$": { [Op.like]: like } },
    ];
  }

  const queryOptions = {
    where,
    include: [
      { association: "item", attributes: ["id", "itemCode", "productName", "unit", "brand"], required: true },
      { association: "warehouse", attributes: ["id", "name", "code", "type"], required: true },
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
      { association: "creator", attributes: ["id", "name"], required: false },
    ],
    order: [
      ["postedAt", "DESC"],
      ["id", "DESC"],
    ],
    distinct: true,
    subQuery: false,
  };

  if (!isAll) {
    queryOptions.limit = Number(limit);
    queryOptions.offset = (Number(page) - 1) * Number(limit);
  }

  const { rows, count } = await StockLedgerEntry.findAndCountAll(queryOptions);

  return {
    data: rows,
    pagination: {
      totalRecords: count,
      totalPages: isAll ? (count > 0 ? 1 : 0) : Math.ceil(count / limit),
      currentPage: isAll ? 1 : page,
      itemsPerPage: isAll ? count : limit,
      isAll,
    },
  };
};

module.exports = {
  postEntries,
  reverseVoucher,
  getSummaryKpis,
  getBalances,
  getItemStock,
  getLedger,
};
