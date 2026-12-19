const { Op } = require("sequelize");
const {
  sequelize,
  Company,
  Supplier,
  PurchaseRequisition,
  PurchaseRequisitionItem,
  PurchaseOrder,
  PurchaseOrderItem,
  MasterList,
  Project,
  ActivityLog,
} = require("../models");
const { httpError } = require("../utils/httpError");
const { toDataUrl } = require("../utils/getBase64File");
const { normalizeRoleName } = require("../middlewares/requireRoles");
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
const { logActivity } = require("./activityLogService");
const { resolveSupplierProfile } = require("./financeProfileService");

const isAdmin = (user) => normalizeRoleName(user?.roleDetails?.name || user?.role) === "ADMIN";

const withPendingQty = (itemJson) => {
  const ordered = Number(itemJson.orderedQty) || 0;
  const accepted = Number(itemJson.acceptedQty) || 0;
  const closedShort = Number(itemJson.closedShortQty) || 0;
  const pendingQty = Math.max(0, round3(ordered - accepted - closedShort));
  return { ...itemJson, pendingQty };
};

const listPurchaseOrders = async (
  companyId,
  { searchTerm = "", status, supplierId, projectId, page = 1, limit = 10, isAll = false } = {}
) => {
  const where = { companyId };
  if (status && status !== "all") where.status = status;
  if (supplierId) where.supplierId = Number(supplierId);
  if (projectId) where.projectId = Number(projectId);
  if (searchTerm) {
    const like = `%${searchTerm}%`;
    where[Op.or] = [
      { poNumber: { [Op.like]: like } },
      { "$supplier.name$": { [Op.like]: like } },
      { "$supplier.supplier_code$": { [Op.like]: like } },
    ];
  }

  const opts = {
    where,
    attributes: { exclude: ["quotationDocument"] },
    include: [
      { association: "supplier", attributes: ["id", "supplierCode", "name", "gstin", "stateCode"] },
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
      {
        association: "items",
        attributes: ["id", "orderedQty", "receivedQty", "acceptedQty", "rejectedQty", "closedShortQty", "billedQty"],
      },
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
    PurchaseOrder.findAndCountAll(opts),
    PurchaseOrder.findAll({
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

  const data = rows.map((po) => {
    const json = po.toJSON();
    const items = (json.items || []).map(withPendingQty);
    const totalOrdered = round3(items.reduce((s, i) => s + (Number(i.orderedQty) || 0), 0));
    const totalAccepted = round3(items.reduce((s, i) => s + (Number(i.acceptedQty) || 0), 0));
    const totalRejected = round3(items.reduce((s, i) => s + (Number(i.rejectedQty) || 0), 0));
    const totalClosedShort = round3(items.reduce((s, i) => s + (Number(i.closedShortQty) || 0), 0));
    const totalPending = round3(items.reduce((s, i) => s + i.pendingQty, 0));
    return {
      ...json,
      items,
      progressSummary: { totalOrdered, totalAccepted, totalRejected, totalClosedShort, totalPending },
    };
  });

  return {
    data,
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

const getPurchaseOrderById = async (companyId, id) => {
  const includes = [
    { association: "supplier" },
    { association: "requisition", attributes: ["id", "prNumber", "status"], required: false },
    { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
    { association: "creator", attributes: ["id", "name", "email"], required: false },
    { association: "approver", attributes: ["id", "name", "email"], required: false },
    {
      association: "items",
      include: [
        {
          association: "item",
          attributes: ["id", "itemCode", "productName", "brand", "modelNumber", "hsnCode", "unit", "gstRate"],
        },
      ],
    },
  ];

  if (sequelize.models.Grn) {
    includes.push({
      association: "grns",
      attributes: ["id", "grnNumber", "postingDate", "supplierChallanNo", "status"],
      required: false,
    });
  }
  if (sequelize.models.PurchaseInvoice) {
    includes.push({
      association: "invoices",
      attributes: ["id", "invoiceNumber", "supplierInvoiceNo", "status", "matchStatus", "grandTotal"],
      required: false,
    });
  }

  const po = await PurchaseOrder.findOne({ where: { id, companyId }, include: includes });
  if (!po) throw httpError(404, "Purchase Order not found.");

  const [activities, profile] = await Promise.all([
    ActivityLog.findAll({
      where: { entityType: "purchase_order", entityId: po.id },
      order: [["createdAt", "DESC"]],
    }),
    resolveSupplierProfile(companyId),
  ]);

  const json = po.toJSON();
  json.quotationDocument = toDataUrl(json.quotationDocument, json.quotationDocumentContentType);
  json.items = (json.items || []).map(withPendingQty);
  json.companyProfile = profile
    ? {
        name: profile.supplierTradeName || profile.supplierName || "",
        legalName: profile.supplierName || profile.supplierTradeName || "",
        address: profile.supplierAddress || "",
        gstin: profile.supplierGstin || "",
        pan: profile.supplierPan || "",
        stateCode: profile.supplierStateCode || "",
        phone: profile.supplierPhone || "",
        email: profile.supplierEmail || "",
        logoDataUrl: profile.logoDataUrl || null,
      }
    : null;
  return { ...json, activities };
};

const buildValidatedPoLines = async ({ companyId, supplier, items, transaction }) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, "Add at least one line item to the Purchase Order.");
  }

  const itemIds = [...new Set(items.map((l) => Number(l.itemId)))];
  const masterItems = await MasterList.findAll({
    where: { id: { [Op.in]: itemIds } },
    transaction,
  });
  const byId = new Map(masterItems.map((m) => [m.id, m]));

  const company = await Company.findByPk(companyId, { attributes: ["id", "state"], transaction });
  const companyStateCode = await resolveCompanyStateCode(company, { transaction });
  const supplierStateCode = resolveSupplierStateCode(supplier);
  const intraState = isIntraStateSupply(companyStateCode, supplierStateCode);

  const rawLines = items.map((line) => {
    const itemId = Number(line.itemId);
    const master = byId.get(itemId);
    if (!master) throw httpError(400, `Item #${itemId} not found in Item Master.`);

    const orderedQty = round3(line.orderedQty ?? line.qty);
    if (!(orderedQty > 0)) {
      throw httpError(400, `Ordered quantity for "${master.productName}" must be greater than zero.`);
    }

    const rate = round4(line.rate ?? master.defaultPurchaseRate ?? 0);
    if (rate < 0) {
      throw httpError(400, `Rate for "${master.productName}" cannot be negative.`);
    }

    const discountPercent = round2(line.discountPercent ?? 0);
    if (discountPercent < 0 || discountPercent > 100) {
      throw httpError(400, "Discount percent must be between 0 and 100.");
    }

    const gstRate = round2(line.gstRate !== undefined && line.gstRate !== null ? line.gstRate : master.gstRate ?? 0);
    if (gstRate < 0 || gstRate > 100) {
      throw httpError(400, "GST rate must be between 0 and 100.");
    }

    return {
      itemId,
      prItemId: line.prItemId ? Number(line.prItemId) : null,
      description: line.description ? String(line.description).trim() : master.productName,
      hsn: line.hsn ? String(line.hsn).trim() : master.hsnCode || null,
      unit: line.unit ? String(line.unit).trim() : master.unit || null,
      qty: orderedQty,
      orderedQty,
      rate,
      discountPercent,
      gstRate,
    };
  });

  const totals = calculateDocumentTotals(rawLines, { isIntraState: intraState });
  return totals;
};

const createPurchaseOrder = async (companyId, data, user, file = null) =>
  sequelize.transaction(async (transaction) => {
    const supplier = await Supplier.findOne({
      where: { id: data.supplierId },
      transaction,
    });
    if (!supplier) throw httpError(400, "Supplier not found.");
    if (supplier.status !== "ACTIVE") {
      throw httpError(409, "Cannot create a Purchase Order for an INACTIVE supplier.");
    }

    if (data.projectId) {
      const proj = await Project.findOne({ where: { id: data.projectId, companyId }, transaction });
      if (!proj) throw httpError(400, "Selected project does not belong to this company.");
    }

    const calc = await buildValidatedPoLines({ companyId, supplier, items: data.items, transaction });
    const poNumber = await documentNumberService.next("PO", companyId, transaction);

    // If any PO lines are linked to PR items (e.g., auto-filled from project requisitions), update PR orderedQty & status
    const prItemIds = [...new Set(calc.lines.map((l) => l.prItemId).filter(Boolean))];
    let inferredPrId = data.prId || null;
    if (prItemIds.length > 0) {
      const prItems = await PurchaseRequisitionItem.findAll({
        where: { id: { [Op.in]: prItemIds } },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const prItemMap = new Map(prItems.map((i) => [i.id, i]));
      const touchedPrIds = new Set();

      for (const line of calc.lines) {
        if (!line.prItemId) continue;
        const prLine = prItemMap.get(line.prItemId);
        if (!prLine) {
          throw httpError(400, `Linked requisition item #${line.prItemId} not found.`);
        }
        const remaining = round3(Number(prLine.qty) - Number(prLine.orderedQty || 0));
        if (line.orderedQty > remaining + 0.0001) {
          throw httpError(
            400,
            `Ordered qty (${line.orderedQty}) exceeds remaining requisition qty (${remaining}) for item "${line.description}".`
          );
        }
        prLine.orderedQty = round3(Number(prLine.orderedQty || 0) + line.orderedQty);
        await prLine.save({ transaction });
        touchedPrIds.add(prLine.prId);
      }

      if (!inferredPrId && touchedPrIds.size === 1) {
        inferredPrId = [...touchedPrIds][0];
      }

      if (touchedPrIds.size > 0) {
        const touchedPrs = await PurchaseRequisition.findAll({
          where: { id: { [Op.in]: [...touchedPrIds] }, companyId },
          include: [{ association: "items" }],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        for (const pr of touchedPrs) {
          if (pr.status !== "APPROVED") {
            throw httpError(409, `Requisition ${pr.prNumber} must be APPROVED before converting to a PO.`);
          }
          const allOrdered = (pr.items || []).every(
            (l) => round3(Number(l.qty) - Number(l.orderedQty || 0)) <= 0
          );
          if (allOrdered) {
            pr.status = "ORDERED";
            pr.updatedBy = user.id;
            await pr.save({ transaction });
          }
        }
      }
    }

    const po = await PurchaseOrder.create(
      {
        companyId,
        poNumber,
        supplierId: supplier.id,
        prId: inferredPrId,
        projectId: data.projectId || null,
        orderDate: data.orderDate || documentNumberService.todayIST(),
        expectedDate: data.expectedDate || null,
        status: "DRAFT",
        paymentTermsDays:
          data.paymentTermsDays !== undefined ? Number(data.paymentTermsDays) : supplier.paymentTermsDays,
        deliveryAddress: data.deliveryAddress ? String(data.deliveryAddress).trim() : null,
        termsText: data.termsText ? String(data.termsText).trim() : null,
        quotationDocument: file ? file.buffer : null,
        quotationDocumentContentType: file ? file.mimetype : null,
        isIntraState: calc.isIntraState,
        subtotal: calc.subtotal,
        discountTotal: calc.discountTotal,
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        roundOff: calc.roundOff,
        grandTotal: calc.grandTotal,
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await PurchaseOrderItem.bulkCreate(
      calc.lines.map((l) => ({
        poId: po.id,
        itemId: l.itemId,
        prItemId: l.prItemId,
        description: l.description,
        hsn: l.hsn,
        unit: l.unit,
        orderedQty: l.orderedQty,
        rate: l.rate,
        discountPercent: l.discountPercent,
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
      entityType: "purchase_order",
      entityId: po.id,
      action: "CREATED",
      details: `PO ${poNumber} created for ${supplier.name} (Total ₹${calc.grandTotal})`,
      user,
      transaction,
    });

    return po.id;
  });

const createFromRequisition = async (companyId, prId, data, user, file = null) =>
  sequelize.transaction(async (transaction) => {
    const pr = await PurchaseRequisition.findOne({
      where: { id: prId, companyId },
      include: [
        {
          association: "items",
          include: [{ association: "item" }],
        },
      ],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!pr) throw httpError(404, "Purchase Requisition not found.");
    if (pr.status !== "APPROVED") {
      throw httpError(409, "Purchase Order can only be created from an APPROVED requisition.");
    }

    const supplier = await Supplier.findOne({
      where: { id: data.supplierId },
      transaction,
    });
    if (!supplier) throw httpError(400, "Supplier not found.");
    if (supplier.status !== "ACTIVE") {
      throw httpError(409, "Cannot create a Purchase Order for an INACTIVE supplier.");
    }

    const overrideMap = new Map(
      (Array.isArray(data.items) ? data.items : []).map((i) => [Number(i.prItemId || i.itemId), i])
    );

    const poItemsPayload = [];
    for (const prLine of pr.items) {
      const remaining = round3(Number(prLine.qty) - Number(prLine.orderedQty));
      if (remaining <= 0) continue;

      const override = overrideMap.get(prLine.id) || overrideMap.get(prLine.itemId) || {};
      const orderQty = override.orderedQty !== undefined ? round3(override.orderedQty) : remaining;
      if (orderQty <= 0) continue;
      if (orderQty > remaining) {
        throw httpError(400, `Cannot order more than remaining requisition quantity (${remaining}) for item #${prLine.itemId}.`);
      }

      poItemsPayload.push({
        itemId: prLine.itemId,
        prItemId: prLine.id,
        orderedQty: orderQty,
        rate: override.rate ?? prLine.item?.defaultPurchaseRate ?? 0,
        discountPercent: override.discountPercent ?? 0,
        gstRate: override.gstRate ?? prLine.item?.gstRate ?? 0,
      });

      prLine.orderedQty = round3(Number(prLine.orderedQty) + orderQty);
      await prLine.save({ transaction });
    }

    if (poItemsPayload.length === 0) {
      throw httpError(400, "All items in this requisition have already been ordered.");
    }

    const allOrdered = pr.items.every((l) => round3(Number(l.qty) - Number(l.orderedQty)) <= 0);
    if (allOrdered) {
      pr.status = "ORDERED";
      pr.updatedBy = user.id;
      await pr.save({ transaction });
    }

    const calc = await buildValidatedPoLines({ companyId, supplier, items: poItemsPayload, transaction });
    const poNumber = await documentNumberService.next("PO", companyId, transaction);

    const po = await PurchaseOrder.create(
      {
        companyId,
        poNumber,
        supplierId: supplier.id,
        prId: pr.id,
        projectId: data.projectId ?? pr.projectId ?? null,
        orderDate: data.orderDate || documentNumberService.todayIST(),
        expectedDate: data.expectedDate || pr.requiredByDate || null,
        status: "DRAFT",
        paymentTermsDays:
          data.paymentTermsDays !== undefined ? Number(data.paymentTermsDays) : supplier.paymentTermsDays,
        deliveryAddress: data.deliveryAddress ? String(data.deliveryAddress).trim() : null,
        termsText: data.termsText ? String(data.termsText).trim() : null,
        quotationDocument: file ? file.buffer : null,
        quotationDocumentContentType: file ? file.mimetype : null,
        isIntraState: calc.isIntraState,
        subtotal: calc.subtotal,
        discountTotal: calc.discountTotal,
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        roundOff: calc.roundOff,
        grandTotal: calc.grandTotal,
        createdBy: user.id,
        updatedBy: user.id,
      },
      { transaction }
    );

    await PurchaseOrderItem.bulkCreate(
      calc.lines.map((l) => ({
        poId: po.id,
        itemId: l.itemId,
        prItemId: l.prItemId,
        description: l.description,
        hsn: l.hsn,
        unit: l.unit,
        orderedQty: l.orderedQty,
        rate: l.rate,
        discountPercent: l.discountPercent,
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
      entityType: "purchase_order",
      entityId: po.id,
      action: "CREATED",
      details: `PO ${poNumber} created from Requisition ${pr.prNumber}`,
      user,
      transaction,
    });

    return po.id;
  });

const updatePurchaseOrder = async (companyId, id, data, user, file = null) =>
  sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po) throw httpError(404, "Purchase Order not found.");
    if (po.status !== "DRAFT") {
      throw httpError(409, "Only DRAFT Purchase Orders can be edited. Approved POs cannot be edited to fit reality.");
    }

    const supplierId = data.supplierId ?? po.supplierId;
    const supplier = await Supplier.findOne({ where: { id: supplierId }, transaction });
    if (!supplier) throw httpError(400, "Supplier not found.");

    if (data.projectId !== undefined) {
      if (data.projectId) {
        const proj = await Project.findOne({ where: { id: data.projectId, companyId }, transaction });
        if (!proj) throw httpError(400, "Selected project does not belong to this company.");
      }
      po.projectId = data.projectId || null;
    }

    po.supplierId = supplier.id;
    if (data.orderDate !== undefined) po.orderDate = data.orderDate;
    if (data.expectedDate !== undefined) po.expectedDate = data.expectedDate || null;
    if (data.paymentTermsDays !== undefined) po.paymentTermsDays = Number(data.paymentTermsDays);
    if (data.deliveryAddress !== undefined) po.deliveryAddress = data.deliveryAddress ? String(data.deliveryAddress).trim() : null;
    if (data.termsText !== undefined) po.termsText = data.termsText ? String(data.termsText).trim() : null;
    if (file) {
      po.quotationDocument = file.buffer;
      po.quotationDocumentContentType = file.mimetype;
    } else if (data.removeQuotationDocument) {
      po.quotationDocument = null;
      po.quotationDocumentContentType = null;
    }

    if (Array.isArray(data.items)) {
      const calc = await buildValidatedPoLines({ companyId, supplier, items: data.items, transaction });
      await PurchaseOrderItem.destroy({ where: { poId: po.id }, transaction });
      await PurchaseOrderItem.bulkCreate(
        calc.lines.map((l) => ({
          poId: po.id,
          itemId: l.itemId,
          prItemId: l.prItemId,
          description: l.description,
          hsn: l.hsn,
          unit: l.unit,
          orderedQty: l.orderedQty,
          rate: l.rate,
          discountPercent: l.discountPercent,
          gstRate: l.gstRate,
          taxableAmount: l.taxableAmount,
          cgstAmount: l.cgstAmount,
          sgstAmount: l.sgstAmount,
          igstAmount: l.igstAmount,
          lineTotal: l.lineTotal,
        })),
        { transaction }
      );
      po.isIntraState = calc.isIntraState;
      po.subtotal = calc.subtotal;
      po.discountTotal = calc.discountTotal;
      po.taxableTotal = calc.taxableTotal;
      po.cgstTotal = calc.cgstTotal;
      po.sgstTotal = calc.sgstTotal;
      po.igstTotal = calc.igstTotal;
      po.roundOff = calc.roundOff;
      po.grandTotal = calc.grandTotal;
    }

    po.updatedBy = user.id;
    await po.save({ transaction });

    await logActivity({
      entityType: "purchase_order",
      entityId: po.id,
      action: "UPDATED",
      details: `PO ${po.poNumber} updated`,
      user,
      transaction,
    });

    return po.id;
  });

const submitPurchaseOrder = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po) throw httpError(404, "Purchase Order not found.");
    if (po.status !== "DRAFT") {
      throw httpError(409, `Cannot submit Purchase Order in ${po.status} status.`);
    }

    const count = await PurchaseOrderItem.count({ where: { poId: po.id }, transaction });
    if (count === 0) throw httpError(400, "Purchase Order must have at least one item.");

    po.status = "PENDING_APPROVAL";
    po.rejectionReason = null;
    po.updatedBy = user.id;
    await po.save({ transaction });

    await logActivity({
      entityType: "purchase_order",
      entityId: po.id,
      action: "SUBMITTED",
      details: `PO ${po.poNumber} submitted for approval`,
      user,
      transaction,
    });

    return po.id;
  });

const approvePurchaseOrder = async (companyId, id, user) =>
  sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po) throw httpError(404, "Purchase Order not found.");
    if (po.status !== "PENDING_APPROVAL") {
      throw httpError(409, `Only PENDING_APPROVAL Purchase Orders can be approved (current: ${po.status}).`);
    }
    if (!isAdmin(user) && po.createdBy === user.id) {
      throw httpError(403, "You cannot approve your own Purchase Order.");
    }

    po.status = "APPROVED";
    po.approvedBy = user.id;
    po.approvedAt = new Date();
    po.rejectionReason = null;
    po.updatedBy = user.id;
    await po.save({ transaction });

    await logActivity({
      entityType: "purchase_order",
      entityId: po.id,
      action: "APPROVED",
      details: `PO ${po.poNumber} approved`,
      user,
      transaction,
    });

    return po.id;
  });

const rejectPurchaseOrder = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po) throw httpError(404, "Purchase Order not found.");
    if (po.status !== "PENDING_APPROVAL") {
      throw httpError(409, "Only PENDING_APPROVAL Purchase Orders can be rejected.");
    }
    if (!reason || !String(reason).trim()) {
      throw httpError(400, "Rejection reason is required.");
    }

    po.status = "DRAFT";
    po.rejectionReason = String(reason).trim().slice(0, 500);
    po.updatedBy = user.id;
    await po.save({ transaction });

    await logActivity({
      entityType: "purchase_order",
      entityId: po.id,
      action: "REJECTED",
      details: `PO ${po.poNumber} returned to DRAFT: ${po.rejectionReason}`,
      user,
      transaction,
    });

    return po.id;
  });

const cancelPurchaseOrder = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po) throw httpError(404, "Purchase Order not found.");
    if (!["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(po.status)) {
      throw httpError(409, `Purchase Order in ${po.status} status cannot be cancelled.`);
    }

    const items = await PurchaseOrderItem.findAll({
      where: { poId: po.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (items.some((i) => Number(i.receivedQty) > 0 || Number(i.acceptedQty) > 0)) {
      throw httpError(409, "Purchase Order cannot be cancelled because goods have already been received.");
    }

    if (sequelize.models.Grn) {
      const activeGrns = await sequelize.models.Grn.count({
        where: { poId: po.id, status: { [Op.ne]: "CANCELLED" } },
        transaction,
      });
      if (activeGrns > 0) {
        throw httpError(409, "Purchase Order has active GRN(s); cancel them first.");
      }
    }

    // Roll back requisition ordered_qty if created from PR
    for (const item of items) {
      if (item.prItemId) {
        const prItem = await PurchaseRequisitionItem.findByPk(item.prItemId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (prItem) {
          prItem.orderedQty = Math.max(0, round3(Number(prItem.orderedQty) - Number(item.orderedQty)));
          await prItem.save({ transaction });
        }
      }
    }
    if (po.prId) {
      const pr = await PurchaseRequisition.findByPk(po.prId, { transaction, lock: transaction.LOCK.UPDATE });
      if (pr && pr.status === "ORDERED") {
        pr.status = "APPROVED";
        await pr.save({ transaction });
      }
    }

    po.status = "CANCELLED";
    po.cancelReason = reason ? String(reason).trim().slice(0, 500) : null;
    po.updatedBy = user.id;
    await po.save({ transaction });

    await logActivity({
      entityType: "purchase_order",
      entityId: po.id,
      action: "CANCELLED",
      details: `PO ${po.poNumber} cancelled${po.cancelReason ? `: ${po.cancelReason}` : ""}`,
      user,
      transaction,
    });

    return po.id;
  });

/**
 * Recalculates PO status from its line items inside a transaction:
 * - nothing accepted & pending > 0 -> APPROVED
 * - some accepted & pending > 0 -> PARTIALLY_RECEIVED
 * - all lines pending = 0 and closed_short = 0 -> FULLY_RECEIVED
 * - all lines pending = 0 and any closed_short > 0 -> CLOSED
 */
const recalculateStatus = async (po, transaction) => {
  const items = await PurchaseOrderItem.findAll({
    where: { poId: po.id },
    transaction,
  });

  let totalAccepted = 0;
  let totalClosedShort = 0;
  let totalPending = 0;

  for (const item of items) {
    const ordered = Number(item.orderedQty) || 0;
    const accepted = Number(item.acceptedQty) || 0;
    const closedShort = Number(item.closedShortQty) || 0;
    const pending = Math.max(0, round3(ordered - accepted - closedShort));
    totalAccepted = round3(totalAccepted + accepted);
    totalClosedShort = round3(totalClosedShort + closedShort);
    totalPending = round3(totalPending + pending);
  }

  if (totalPending <= 0) {
    po.status = totalClosedShort > 0 ? "CLOSED" : "FULLY_RECEIVED";
  } else if (totalAccepted > 0) {
    po.status = "PARTIALLY_RECEIVED";
  } else {
    po.status = "APPROVED";
  }

  await po.save({ transaction });
  return po.status;
};

const closeShort = async (companyId, id, reason, user) =>
  sequelize.transaction(async (transaction) => {
    const po = await PurchaseOrder.findOne({
      where: { id, companyId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!po) throw httpError(404, "Purchase Order not found.");
    if (!["APPROVED", "PARTIALLY_RECEIVED"].includes(po.status)) {
      throw httpError(409, `Only APPROVED or PARTIALLY_RECEIVED Purchase Orders can be closed short.`);
    }

    const items = await PurchaseOrderItem.findAll({
      where: { poId: po.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    let anyClosed = false;
    for (const item of items) {
      const pending = Math.max(
        0,
        round3(Number(item.orderedQty) - Number(item.acceptedQty) - Number(item.closedShortQty))
      );
      if (pending > 0) {
        item.closedShortQty = round3(Number(item.closedShortQty) + pending);
        await item.save({ transaction });
        anyClosed = true;
      }
    }

    if (!anyClosed) {
      throw httpError(409, "This Purchase Order has no pending quantity left to close short.");
    }

    po.closeReason = reason ? String(reason).trim().slice(0, 500) : "Closed short";
    po.updatedBy = user.id;
    await recalculateStatus(po, transaction);

    await logActivity({
      entityType: "purchase_order",
      entityId: po.id,
      action: "CLOSED_SHORT",
      details: `PO ${po.poNumber} closed short: ${po.closeReason}`,
      user,
      transaction,
    });

    return po.id;
  });

const getReceivableLines = async (companyId, poId) => {
  const po = await PurchaseOrder.findOne({
    where: { id: poId, companyId },
    include: [
      { association: "supplier", attributes: ["id", "supplierCode", "name", "gstin", "stateCode"] },
      { association: "project", attributes: ["id", ["code", "projectCode"], ["name", "projectName"]], required: false },
      {
        association: "items",
        include: [
          {
            association: "item",
            attributes: ["id", "itemCode", "productName", "brand", "modelNumber", "unit", "hsnCode", "gstRate"],
          },
        ],
      },
    ],
  });
  if (!po) throw httpError(404, "Purchase Order not found.");
  if (!["APPROVED", "PARTIALLY_RECEIVED"].includes(po.status)) {
    throw httpError(409, `PO ${po.poNumber} is in ${po.status} status and cannot receive goods.`);
  }

  const lines = po.items
    .map((item) => withPendingQty(item.toJSON()))
    .filter((line) => line.pendingQty > 0);

  return { po: po.toJSON(), lines };
};

const getSuggestedRate = async (companyId, { supplierId, itemId }) => {
  const master = await MasterList.findByPk(Number(itemId), {
    attributes: ["id", "itemCode", "productName", "gstRate", "defaultPurchaseRate", "unit"],
  });
  if (!master) throw httpError(404, "Item not found in Item Master.");

  let lastPoItem = null;
  if (supplierId) {
    lastPoItem = await PurchaseOrderItem.findOne({
      where: { itemId: Number(itemId) },
      include: [
        {
          association: "purchaseOrder",
          attributes: ["id", "poNumber", "orderDate", "status", "companyId", "supplierId"],
          where: {
            companyId,
            supplierId: Number(supplierId),
            status: { [Op.ne]: "CANCELLED" },
          },
          required: true,
        },
      ],
      order: [
        [{ model: PurchaseOrder, as: "purchaseOrder" }, "orderDate", "DESC"],
        ["id", "DESC"],
      ],
    });
  }

  const lastPurchaseRate = lastPoItem ? Number(lastPoItem.rate) : null;
  const lastPurchaseDiscountPercent = lastPoItem ? Number(lastPoItem.discountPercent || 0) : null;
  const defaultPurchaseRate =
    master.defaultPurchaseRate !== null && master.defaultPurchaseRate !== undefined
      ? Number(master.defaultPurchaseRate)
      : null;

  let suggestedRate = null;
  let source = "NONE";
  if (lastPurchaseRate !== null) {
    suggestedRate = lastPurchaseRate;
    source = "LAST_PURCHASE";
  } else if (defaultPurchaseRate !== null) {
    suggestedRate = defaultPurchaseRate;
    source = "ITEM_MASTER";
  }

  return {
    itemId: master.id,
    supplierId: supplierId ? Number(supplierId) : null,
    lastPurchaseRate,
    lastPurchaseDiscountPercent,
    lastPoNumber: lastPoItem?.purchaseOrder?.poNumber || null,
    lastOrderDate: lastPoItem?.purchaseOrder?.orderDate || null,
    defaultPurchaseRate,
    gstRate: master.gstRate !== null && master.gstRate !== undefined ? Number(master.gstRate) : null,
    suggestedRate,
    source,
  };
};

module.exports = {
  listPurchaseOrders,
  getPurchaseOrderById,
  getSuggestedRate,
  createPurchaseOrder,
  createFromRequisition,
  updatePurchaseOrder,
  submitPurchaseOrder,
  approvePurchaseOrder,
  rejectPurchaseOrder,
  cancelPurchaseOrder,
  recalculateStatus,
  closeShort,
  getReceivableLines,
};
