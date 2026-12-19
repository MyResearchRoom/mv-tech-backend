const { Op } = require('sequelize');
const {
  sequelize,
  MaterialIssue,
  ExecutionMaterialReceipt,
  Grn,
} = require('../models');
const { httpError } = require('../utils/httpError');
const { computeInvoiceTotals } = require('../utils/financeCalc');
const { resolveSupplierProfile, resolveBuyerProfile } = require('./financeProfileService');
const { stateNameFromCode } = require('../utils/gstStates');
const documentNumberService = require('./documentNumberService');

const parseIssueDate = (dateStr) => {
  if (!dateStr) return new Date();
  const clean = String(dateStr).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const dt = new Date(`${clean}T12:00:00Z`);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  const dt = new Date(dateStr);
  return Number.isNaN(dt.getTime()) ? new Date() : dt;
};

/**
 * Ensures a SUBMITTED MaterialIssue has a persistent sequential Delivery Challan number,
 * and syncs it onto any linked ExecutionMaterialReceipt rows.
 */
const ensureChallanOnIssue = async (issue, { companyId, transaction }) => {
  if (!issue || issue.status !== 'SUBMITTED') return issue?.challanNo || null;

  let challanNo = issue.challanNo;
  let challanDate = issue.challanDate || issue.issueDate || documentNumberService.todayIST();

  if (!challanNo) {
    challanNo = await documentNumberService.nextDeliveryChallan(
      companyId,
      transaction,
      parseIssueDate(challanDate)
    );
    await issue.update({ challanNo, challanDate }, { transaction });
  }

  if (ExecutionMaterialReceipt) {
    await ExecutionMaterialReceipt.update(
      { challanNo },
      {
        where: {
          materialIssueId: issue.id,
          [Op.or]: [{ challanNo: null }, { challanNo: '' }],
        },
        transaction,
      }
    );
  }

  return challanNo;
};

const formatCompanyBlock = (supplier) => ({
  name: supplier?.supplierTradeName || supplier?.supplierName || '',
  legalName: supplier?.supplierName || supplier?.supplierTradeName || '',
  address: supplier?.supplierAddress || '',
  gstin: supplier?.supplierGstin || '',
  pan: supplier?.supplierPan || '',
  stateCode: supplier?.supplierStateCode || '',
  phone: supplier?.supplierPhone || '',
  email: supplier?.supplierEmail || '',
  logoDataUrl: supplier?.logoDataUrl || null,
});

const buildChallanFromIssue = async ({ companyId, issueId, projectId = null, transaction }) => {
  const where = { id: Number(issueId), companyId };
  if (projectId) where.projectId = Number(projectId);

  const issue = await MaterialIssue.findOne({
    where,
    include: [
      {
        association: 'project',
        include: [
          { association: 'sourceTower', attributes: ['id', 'towerName'], required: false },
        ],
        required: false,
      },
      { association: 'warehouse', attributes: ['id', 'name', 'code', 'address'], required: false },
      { association: 'creator', attributes: ['id', 'name'], required: false },
      {
        association: 'items',
        include: [
          {
            association: 'item',
            attributes: [
              'id',
              'itemCode',
              'productName',
              'brand',
              'modelNumber',
              'hsnCode',
              'unit',
              'gstRate',
              'defaultPurchaseRate',
            ],
            required: false,
          },
        ],
      },
    ],
    transaction,
  });

  if (!issue) throw httpError(404, 'Material Issue not found.');

  if (issue.status === 'SUBMITTED' && !issue.challanNo) {
    await ensureChallanOnIssue(issue, { companyId, transaction });
  }

  const project = issue.project || null;
  const buyer = await resolveBuyerProfile(project?.clientId || null, project, { transaction });
  const supplier = await resolveSupplierProfile(companyId, buyer.placeOfSupplyStateCode, {
    transaction,
  });

  const isIntraState = Boolean(
    supplier?.supplierStateCode &&
      buyer?.placeOfSupplyStateCode &&
      String(supplier.supplierStateCode).padStart(2, '0') ===
        String(buyer.placeOfSupplyStateCode).padStart(2, '0')
  );

  const rawLines = (issue.items || []).map((line, index) => {
    const qty = Math.max(0, Math.round(Number(line.qty || 0)));
    const rate = Number(line.rate || 0) > 0
      ? Number(line.rate)
      : Number(line.item?.defaultPurchaseRate || 0);
    const gstRate = Number(line.item?.gstRate ?? 0);
    const descParts = [line.item?.productName || `Item #${line.itemId}`];
    if (line.item?.brand) descParts.push(`Make: ${line.item.brand}`);
    if (line.item?.modelNumber) descParts.push(`Model: ${line.item.modelNumber}`);

    return {
      sno: index + 1,
      itemCode: line.item?.itemCode || '',
      description: descParts.join(' — '),
      hsnSac: line.item?.hsnCode || '',
      qty,
      unit: String(line.item?.unit || 'NOS').trim().toUpperCase(),
      rate,
      gstRate,
    };
  });

  const calc = computeInvoiceTotals(rawLines, { isIntraState });

  const linkedReceipt = ExecutionMaterialReceipt
    ? await ExecutionMaterialReceipt.findOne({
        where: {
          materialIssueId: issue.id,
          status: { [Op.notIn]: ['CANCELLED'] },
        },
        attributes: ['id', 'receiptNo', 'status'],
        order: [['id', 'DESC']],
        transaction,
      })
    : null;

  const towerName = project?.sourceTower?.towerName || '';
  const shipTitle = towerName
    ? `${buyer.shipName || project?.name || ''} (${towerName})`
    : buyer.shipName || project?.name || '';

  return {
    watermark:
      issue.status === 'DRAFT' ? 'DRAFT' : issue.status === 'CANCELLED' ? 'CANCELLED' : '',
    issueId: issue.id,
    issueNumber: issue.issueNumber,
    status: issue.status,
    challanNo: issue.challanNo || 'DRAFT',
    challanDate: issue.challanDate || issue.issueDate,
    refNo: issue.issueNumber,
    refDate: issue.issueDate,
    placeOfSupplyState: buyer.placeOfSupplyState || '',
    destination: project?.location || towerName || project?.name || '',
    issuedTo: issue.issuedTo || '',
    remarks: issue.remarks || '',
    warehouse: issue.warehouse
      ? {
          id: issue.warehouse.id,
          name: issue.warehouse.name,
          code: issue.warehouse.code,
          address: issue.warehouse.address || '',
        }
      : null,
    project: project
      ? {
          id: project.id,
          code: project.code,
          name: project.name,
          towerName: towerName || null,
        }
      : null,
    receiptNo: linkedReceipt?.receiptNo || null,
    isIntraState,
    company: formatCompanyBlock(supplier),
    buyer: {
      name: buyer.buyerName || '',
      address: buyer.buyerAddress || '',
      gstin: buyer.buyerGstin || '',
      stateCode: buyer.buyerStateCode || '',
      contactPerson: issue.issuedTo || buyer.buyerContactPerson || '',
    },
    shipTo: {
      name: shipTitle,
      address: buyer.shipAddress || project?.location || '',
      gstin: buyer.buyerGstin || '',
      stateCode: buyer.shipStateCode || '',
    },
    items: calc.lines,
    taxSummary: calc.taxSummary,
    totals: {
      totalQty: calc.lines.reduce((s, l) => s + Math.round(Number(l.qty || 0)), 0),
      subTotal: calc.subTotal,
      taxableTotal: calc.taxableTotal,
      cgstTotal: calc.cgstTotal,
      sgstTotal: calc.sgstTotal,
      igstTotal: calc.igstTotal,
      roundOff: calc.roundOff,
      grandTotal: calc.grandTotal,
    },
    amountInWords: calc.amountInWords,
    taxAmountInWords: calc.taxAmountInWords,
    termsText: [
      'Material issued from store against project requisition/execution work.',
      issue.warehouse?.name ? `Source Store: ${issue.warehouse.name}` : '',
      issue.issuedTo ? `Issued To: ${issue.issuedTo}` : '',
      issue.remarks ? `Note: ${issue.remarks}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
};

const getDeliveryChallanForIssue = async ({ companyId, issueId, projectId = null }) =>
  sequelize.transaction((transaction) =>
    buildChallanFromIssue({ companyId, issueId, projectId, transaction })
  );

const getDeliveryChallanForReceipt = async ({ companyId, projectId, receiptId }) =>
  sequelize.transaction(async (transaction) => {
    const receipt = await ExecutionMaterialReceipt.findOne({
      where: { id: Number(receiptId), projectId: Number(projectId), companyId },
      include: [
        {
          association: 'project',
          include: [{ association: 'sourceTower', attributes: ['id', 'towerName'], required: false }],
          required: false,
        },
        {
          association: 'items',
          include: [
            {
              association: 'masterItem',
              attributes: ['id', 'itemCode', 'productName', 'brand', 'modelNumber', 'hsnCode', 'unit', 'gstRate'],
              required: false,
            },
          ],
          required: false,
        },
      ],
      transaction,
    });

    if (!receipt) throw httpError(404, 'Site material receipt not found.');

    if (receipt.materialIssueId) {
      return buildChallanFromIssue({
        companyId,
        issueId: receipt.materialIssueId,
        projectId,
        transaction,
      });
    }

    // Fallback when inventory is unlinked and a manual site receipt exists
    const project = receipt.project || null;
    const buyer = await resolveBuyerProfile(project?.clientId || null, project, { transaction });
    const supplier = await resolveSupplierProfile(companyId, buyer.placeOfSupplyStateCode, {
      transaction,
    });
    const isIntraState = Boolean(
      supplier?.supplierStateCode &&
        buyer?.placeOfSupplyStateCode &&
        String(supplier.supplierStateCode).padStart(2, '0') ===
          String(buyer.placeOfSupplyStateCode).padStart(2, '0')
    );

    const rawLines = (receipt.items || []).map((line, index) => ({
      sno: index + 1,
      itemCode: line.masterItem?.itemCode || '',
      description: line.masterItem?.productName || `Item #${line.masterListId}`,
      hsnSac: line.masterItem?.hsnCode || '',
      qty: Math.max(0, Math.round(Number(line.dispatchedQty || 0))),
      unit: String(line.masterItem?.unit || 'NOS').trim().toUpperCase(),
      rate: Number(line.unitRate || 0),
      gstRate: Number(line.masterItem?.gstRate ?? 0),
    }));

    const calc = computeInvoiceTotals(rawLines, { isIntraState });

    return {
      watermark: receipt.status === 'CANCELLED' ? 'CANCELLED' : '',
      issueId: null,
      issueNumber: receipt.materialIssueNo || receipt.receiptNo,
      status: receipt.status,
      challanNo: receipt.challanNo || receipt.receiptNo,
      challanDate: receipt.receivedDate || receipt.createdAt,
      refNo: receipt.materialIssueNo || receipt.receiptNo,
      refDate: receipt.receivedDate || receipt.createdAt,
      placeOfSupplyState: buyer.placeOfSupplyState || '',
      destination: project?.location || project?.name || '',
      issuedTo: '',
      remarks: receipt.checkRemarks || receipt.approvalRemarks || '',
      warehouse: receipt.sourceWarehouseName ? { name: receipt.sourceWarehouseName } : null,
      project: project
        ? {
            id: project.id,
            code: project.code,
            name: project.name,
            towerName: project.sourceTower?.towerName || null,
          }
        : null,
      receiptNo: receipt.receiptNo,
      isIntraState,
      company: formatCompanyBlock(supplier),
      buyer: {
        name: buyer.buyerName || '',
        address: buyer.buyerAddress || '',
        gstin: buyer.buyerGstin || '',
        stateCode: buyer.buyerStateCode || '',
        contactPerson: buyer.buyerContactPerson || '',
      },
      shipTo: {
        name: buyer.shipName || project?.name || '',
        address: buyer.shipAddress || project?.location || '',
        gstin: buyer.buyerGstin || '',
        stateCode: buyer.shipStateCode || '',
      },
      items: calc.lines,
      taxSummary: calc.taxSummary,
      totals: {
        totalQty: calc.lines.reduce((s, l) => s + Math.round(Number(l.qty || 0)), 0),
        subTotal: calc.subTotal,
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        roundOff: calc.roundOff,
        grandTotal: calc.grandTotal,
      },
      amountInWords: calc.amountInWords,
      taxAmountInWords: calc.taxAmountInWords,
      termsText: receipt.sourceWarehouseName ? `Source Store: ${receipt.sourceWarehouseName}` : '',
    };
  });

const formatSupplierBlock = (supplier = {}) => {
  const cityState = [supplier.city, supplier.state].filter(Boolean).join(', ');
  const cityPin = supplier.pincode
    ? cityState
      ? `${cityState} - ${supplier.pincode}`
      : supplier.pincode
    : cityState;
  return [supplier.addressLine1, supplier.addressLine2, cityPin].filter(Boolean).join('\n');
};

const getDeliveryChallanForGrn = async ({ companyId, grnId }) =>
  sequelize.transaction(async (transaction) => {
    const grn = await Grn.findOne({
      where: { id: Number(grnId), companyId },
      include: [
        {
          association: 'purchaseOrder',
          include: [
            { association: 'requisition', attributes: ['id', 'prNumber'], required: false },
            {
              association: 'project',
              attributes: ['id', 'code', 'name', 'location'],
              include: [{ association: 'sourceTower', attributes: ['id', 'towerName'], required: false }],
              required: false,
            },
          ],
          required: false,
        },
        { association: 'supplier' },
        { association: 'acceptedWarehouse', attributes: ['id', 'name', 'code', 'address'], required: false },
        { association: 'rejectedWarehouse', attributes: ['id', 'name', 'code', 'address'], required: false },
        { association: 'receiver', attributes: ['id', 'name'], required: false },
        {
          association: 'items',
          include: [
            {
              association: 'item',
              attributes: ['id', 'itemCode', 'productName', 'brand', 'modelNumber', 'hsnCode', 'unit', 'gstRate'],
            },
            { association: 'poItem', attributes: ['id', 'description', 'hsn', 'unit', 'gstRate', 'discountPercent'] },
          ],
        },
      ],
      transaction,
    });

    if (!grn) throw httpError(404, 'GRN not found.');

    const po = grn.purchaseOrder || {};
    const project = po.project || null;
    const supplierParty = grn.supplier || {};
    const companyProfile = await resolveSupplierProfile(companyId, supplierParty.stateCode || '', { transaction });
    const isIntraState =
      po.isIntraState !== undefined && po.isIntraState !== null
        ? Boolean(po.isIntraState)
        : Boolean(
            companyProfile?.supplierStateCode &&
              supplierParty?.stateCode &&
              String(companyProfile.supplierStateCode).padStart(2, '0') ===
                String(supplierParty.stateCode).padStart(2, '0')
          );

    const rawLines = (grn.items || []).map((line, index) => {
      const qty = Number(line.receivedQty || 0);
      const acc = Number(line.acceptedQty || 0);
      const rej = Number(line.rejectedQty || 0);
      const rate = Number(line.rate || 0);
      const gstRate = Number(line.poItem?.gstRate ?? line.item?.gstRate ?? 0);
      const descParts = [line.item?.productName || line.poItem?.description || `Item #${line.itemId}`];
      if (line.item?.brand) descParts.push(`Make: ${line.item.brand}`);
      if (line.item?.modelNumber) descParts.push(`Model: ${line.item.modelNumber}`);

      return {
        sno: index + 1,
        itemCode: line.item?.itemCode || '',
        subNote: `Accepted: ${acc} · Rejected: ${rej}`,
        description: descParts.join(' — '),
        hsnSac: line.poItem?.hsn || line.item?.hsnCode || '',
        qty,
        unit: String(line.item?.unit || line.poItem?.unit || 'NOS').trim().toUpperCase(),
        rate,
        gstRate,
      };
    });

    const calc = computeInvoiceTotals(rawLines, { isIntraState });
    const lineMetaBySno = new Map(rawLines.map((l) => [l.sno, l]));
    const enrichedLines = calc.lines.map((l) => ({
      ...l,
      subNote: lineMetaBySno.get(l.sno)?.subNote || '',
    }));

    const companyBlock = formatCompanyBlock(companyProfile);
    const warehouseLabel = grn.acceptedWarehouse
      ? `${grn.acceptedWarehouse.name}${grn.acceptedWarehouse.code ? ` (${grn.acceptedWarehouse.code})` : ''}`
      : '';
    const projectLabel = project
      ? `${project.code ? `${project.code} — ` : ''}${project.name}${
          project.sourceTower?.towerName ? ` (${project.sourceTower.towerName})` : ''
        }`
      : '';
    const shipAddressParts = [
      warehouseLabel ? `Receiving Store: ${warehouseLabel}` : '',
      grn.acceptedWarehouse?.address || po.deliveryAddress || project?.location || companyBlock.address,
      projectLabel ? `Project: ${projectLabel}` : '',
    ].filter(Boolean);

    const placeOfSupplyState =
      supplierParty.state ||
      (supplierParty.stateCode ? stateNameFromCode(supplierParty.stateCode) : '') ||
      (companyBlock.stateCode ? stateNameFromCode(companyBlock.stateCode) : '');

    return {
      watermark:
        grn.status === 'DRAFT' ? 'DRAFT' : grn.status === 'CANCELLED' ? 'CANCELLED' : '',
      copyLabel: 'Original For Recipient',
      billingHeading: 'Supplier Name & Billing Address',
      shippingHeading: 'Delivery / Receiving Store Address',
      grnId: grn.id,
      grnNumber: grn.grnNumber,
      issueNumber: grn.grnNumber,
      status: grn.status,
      challanNo: grn.supplierChallanNo || grn.grnNumber,
      challanDate: grn.challanDate || grn.postingDate,
      refNo: [po.poNumber, grn.grnNumber].filter(Boolean).join(' / '),
      refDate: po.orderDate || grn.postingDate,
      placeOfSupplyState,
      destination: project?.location || warehouseLabel || project?.name || '',
      isIntraState,
      company: companyBlock,
      buyer: {
        name: supplierParty.name || '',
        address: formatSupplierBlock(supplierParty),
        gstin: supplierParty.gstin || '',
        stateCode: supplierParty.stateCode || '',
        contactPerson: supplierParty.contactPerson || supplierParty.phone || '',
      },
      shipTo: {
        name: companyBlock.name || companyBlock.legalName || '',
        address: shipAddressParts.join('\n'),
        gstin: companyBlock.gstin || '',
        stateCode: companyBlock.stateCode || '',
      },
      items: enrichedLines,
      taxSummary: calc.taxSummary,
      totals: {
        totalQty: calc.lines.reduce((s, l) => s + Number(l.qty || 0), 0),
        subTotal: calc.subTotal,
        taxableTotal: calc.taxableTotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        roundOff: calc.roundOff,
        grandTotal: calc.grandTotal,
      },
      amountInWords: calc.amountInWords,
      taxAmountInWords: calc.taxAmountInWords,
      termsText: [
        grn.vehicleNo ? `Vehicle No: ${grn.vehicleNo}` : '',
        po.requisition?.prNumber ? `Requisition Ref: ${po.requisition.prNumber}` : '',
        grn.receiver?.name ? `Received By: ${grn.receiver.name}` : '',
        grn.remarks ? `Remarks: ${grn.remarks}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  });

module.exports = {
  ensureChallanOnIssue,
  getDeliveryChallanForIssue,
  getDeliveryChallanForReceipt,
  getDeliveryChallanForGrn,
};
