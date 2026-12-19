/* eslint-disable no-console */
"use strict";

/**
 * One-time, idempotent demo data seed script for MV Techproducts ERP
 * Target codebase: backend_15-12-2026-v2 & frontend_15-12-2026-v2
 *
 * Inserts 1 realistic, end-to-end linked demo record into every active
 * module/page of the ERP for the existing active company and Admin user.
 *
 * Usage:
 *   node scripts/seedDemoData.js
 */

require("dotenv").config();

const bcrypt = require("bcrypt");
const { Op } = require("sequelize");

const db = require("../models");
const {
  sequelize,
  Company,
  CompanyGstRegistration,
  User,
  Role,
  Module,
  UserModuleAccess,
  MasterDropdownValue,
  MasterList,
  Warehouse,
  Prospect,
  ProspectProject,
  ProspectTower,
  ProspectTowerFloor,
  UnitType,
  ProspectUnit,
  ProspectUnitRoom,
  Document,
  ProspectEstimation,
  Quotation,
  QuotationItem,
  QuotationPaymentTerm,
  QuotationScope,
  QuotationTerm,
  DirectQuotation,
  DirectQuotationItem,
  DirectQuotationPaymentTerm,
  DirectQuotationScope,
  DirectQuotationTerm,
  Client,
  ClientPurchaseOrder,
  ClientDocument,
  Project,
  SalesOrder,
  SalesOrderItem,
  Contractor,
  WorkOrder,
  Supplier,
  PurchaseRequisition,
  PurchaseOrder,
  Grn,
  PurchaseReturn,
  PurchaseInvoice,
  DebitNote,
  StockReservation,
  MaterialIssue,
  StockBalance,
  StockLedgerEntry,
  ActivityLog,
} = db;

const { masterListKey } = require("../utils/masterListKey");
const { calculateDocumentTotals, round2, round3 } = require("../utils/gstCalc");
const { MASTER_TYPE_CODES, ACTIVITY_ACTIONS } = require("../utils/constants");

const warehouseService = require("../services/warehouseService");
const inventorySettingsService = require("../services/inventorySettingsService");
const supplierService = require("../services/supplierService");
const prospectService = require("../services/prospectService");
const prospectEstimationService = require("../services/prospectEstimationService");
const prospectConversionService = require("../services/prospectConversionService");
const clientPurchaseOrderService = require("../services/clientPurchaseOrderService");
const salesOrderService = require("../services/salesOrderService");
const contractorService = require("../services/contractorService");
const workOrderService = require("../services/workOrderService");
const purchaseRequisitionService = require("../services/purchaseRequisitionService");
const purchaseOrderService = require("../services/purchaseOrderService");
const grnService = require("../services/grnService");
const purchaseReturnService = require("../services/purchaseReturnService");
const purchaseInvoiceService = require("../services/purchaseInvoiceService");
const debitNoteService = require("../services/debitNoteService");
const reservationAndIssueService = require("../services/reservationAndIssueService");

const DEMO_KEYS = Object.freeze({
  EMPLOYEE_EMAIL: "demo.pm@mvtech.in",
  ITEM_CODE: "ITEM-DEMO-001",
  ITEM_NAME: "Upright Brass Fire Sprinkler Head 15mm (68C)",
  ITEM_BRAND: "Tyco",
  ITEM_MODEL: "TY-B-15",
  PROSPECT_COMPANY: "Apex Horizon Builders Pvt Ltd",
  PROSPECT_PROJECT_NAME: "Apex Crest Commercial Park",
  TOWER_NAME: "Tower A",
  DRAWING_FILE: "Tower-A-Sprinkler-Layout-Demo.pdf",
  QUOTATION_TITLE: "Fire Sprinkler Supply & Installation - Tower A (Demo)",
  DIRECT_QUOTATION_TITLE: "Additional Sprinkler Spares Quotation (Demo)",
  CLIENT_PO_NUMBER: "AHB-PO-2026-001",
  CONTRACTOR_NAME: "Shakti Fire Installers Demo",
  SITE_WH_CODE: "SITE-DEMO-01",
  SUPPLIER_NAME: "Metro Fire Equipments Pvt Ltd",
  CHALLAN_NO: "MFE-CH-2026-001",
  SUPPLIER_INVOICE_NO: "MFE-INV-2026-001",
});

const todayIST = () => {
  const now = new Date();
  const istMs = now.getTime() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
};

const addDaysISO = (isoDate, days) => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Minimal valid single-page PDF bytes so BLOB downloads/previews open cleanly. */
const buildSamplePdfBuffer = (label = "MV Techproducts Demo Document") => {
  const safe = String(label).replace(/[()\\]/g, "");
  const content = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>endobj\n4 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n5 0 obj<</Length ${44 + safe.length}>>stream\nBT /F1 14 Tf 72 720 Td (${safe}) Tj ET\nendstream endobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000056 00000 n \n0000000111 00000 n \n0000000229 00000 n \n0000000297 00000 n \ntrailer<</Size 6/Root 1 0 R>>\nstartxref\n395\n%%EOF\n`;
  return Buffer.from(content, "utf8");
};

const nextPrefixedYearNo = async (model, column, prefix, padLen, transaction) => {
  const rows = await model.findAll({
    where: { [column]: { [Op.like]: `${prefix}%` } },
    attributes: [column],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  let maxNo = 0;
  for (const r of rows) {
    const val = String(r[column] || "");
    const tail = val.slice(prefix.length).replace(/\D.*$/, "");
    const n = parseInt(tail, 10);
    if (Number.isFinite(n) && n > maxNo) maxNo = n;
  }
  return `${prefix}${String(maxNo + 1).padStart(padLen, "0")}`;
};

async function run() {
  const today = todayIST();
  const summary = [];
  const record = (moduleName, action, entity, details) => {
    summary.push({ moduleName, action, entity, details });
  };

  const originalTransaction = sequelize.transaction.bind(sequelize);

  try {
    await originalTransaction(async (outerTx) => {
      // Bridge nested service `sequelize.transaction(...)` calls onto the single outer transaction
      // so the entire seed executes atomically without pool lock contention.
      sequelize.transaction = async (arg1, arg2) => {
        const fn = typeof arg1 === "function" ? arg1 : arg2;
        if (typeof fn === "function") return fn(outerTx);
        return outerTx;
      };

      // ------------------------------------------------------------------
      // 0. Locate existing active Company & Admin User
      // ------------------------------------------------------------------
      const company =
        (await Company.findOne({ where: { status: "Active" }, order: [["id", "ASC"]], transaction: outerTx })) ||
        (await Company.findOne({ order: [["id", "ASC"]], transaction: outerTx }));
      if (!company) {
        throw new Error("No Company found in database. Create/seed an active Company before running this script.");
      }

      const adminUser =
        (await User.findOne({
          where: { email: "admin@gmail.com" },
          include: [{ association: "roleDetails" }],
          transaction: outerTx,
        })) ||
        (await User.findOne({
          where: { roleId: 1 },
          include: [{ association: "roleDetails" }],
          order: [["id", "ASC"]],
          transaction: outerTx,
        }));
      if (!adminUser) {
        throw new Error("No Admin user found in database.");
      }
      // Services expect `user.roleDetails.name` or `user.role`
      const actingUser = {
        id: adminUser.id,
        name: adminUser.name,
        email: adminUser.email,
        role: adminUser.roleDetails?.name || adminUser.role || "Admin",
        roleDetails: adminUser.roleDetails ? adminUser.roleDetails.toJSON() : { id: adminUser.roleId || 1, name: "Admin" },
      };
      const actingUserId = actingUser.id;
      const companyId = company.id;

      // ------------------------------------------------------------------
      // 1. Settings: Company GSTIN, Sample Employee + Module Access, Inventory Settings
      // ------------------------------------------------------------------
      let companyGstin = await CompanyGstRegistration.findOne({ where: { companyId }, transaction: outerTx });
      if (!companyGstin) {
        const pan = (company.pan || "AABCT1234F").toUpperCase();
        companyGstin = await CompanyGstRegistration.create(
          {
            companyId,
            gstin: `27${pan}1Z5`,
            state: company.state || "Maharashtra",
            address: company.registeredOfficeAddress || "Baner, Pune, Maharashtra",
            gstRegistrationStatus: "Registered",
            gstRegistrationType: "Regular",
            taxCalculationPreference: "Exclusive",
            defaultGstConfiguration: "Intra-State",
            defaultPlaceOfSupply: company.state || "Maharashtra",
          },
          { transaction: outerTx }
        );
        record("Settings (GSTIN)", "CREATED", companyGstin.gstin, `Registered for ${company.companyName}`);
      } else {
        record("Settings (GSTIN)", "SKIPPED", companyGstin.gstin, "Company GSTIN already exists");
      }

      let demoEmployee = await User.findOne({ where: { email: DEMO_KEYS.EMPLOYEE_EMAIL }, transaction: outerTx });
      if (!demoEmployee) {
        const pmRole = await Role.findOne({
          where: { name: { [Op.like]: "%Project Manager%" } },
          transaction: outerTx,
        });
        const passwordHash = await bcrypt.hash("Demo@1234", 10);
        demoEmployee = await User.create(
          {
            name: "Rohan Joshi (Demo PM)",
            email: DEMO_KEYS.EMPLOYEE_EMAIL,
            mobileNumber: "9822098765",
            gender: "Male",
            role: pmRole?.name || "Project Manager",
            roleId: pmRole?.id || 4,
            department: "Operations",
            designation: "Project Manager",
            employeeType: "Full-Time",
            password: passwordHash,
            active: true,
          },
          { transaction: outerTx }
        );

        const targetModuleKeys = ["prospects", "clients", "projects", "design-drawings", "boq-estimation", "quotations-po", "inventory-grn", "procurement"];
        const modules = await Module.findAll({
          where: { key: { [Op.in]: targetModuleKeys } },
          attributes: ["id"],
          transaction: outerTx,
        });
        if (modules.length > 0) {
          await UserModuleAccess.bulkCreate(
            modules.map((m) => ({ userId: demoEmployee.id, moduleId: m.id, assignedBy: actingUserId })),
            { ignoreDuplicates: true, transaction: outerTx }
          );
        }
        record("Settings (Employee)", "CREATED", demoEmployee.email, `Role: ${demoEmployee.role} with ${modules.length} module permissions`);
      } else {
        record("Settings (Employee)", "SKIPPED", demoEmployee.email, "Demo employee already exists");
      }

      await inventorySettingsService.getOrCreateSettings(companyId, { transaction: outerTx, userId: actingUserId });
      record("Settings (Inventory)", "ENSURED", `Company #${companyId}`, "Inventory tolerance & auto-reserve settings ready");

      // ------------------------------------------------------------------
      // 2. Inventory -> Warehouses (defaults + check) & Item Master
      // ------------------------------------------------------------------
      const defaultWhs = await warehouseService.ensureDefaultWarehouses(companyId, {
        transaction: outerTx,
        userId: actingUserId,
      });
      const mainWh = defaultWhs.find((w) => w.type === "MAIN");
      const rejWh = defaultWhs.find((w) => w.type === "REJECTED");
      record("Inventory (Default Warehouses)", "ENSURED", `${mainWh.code}, ${rejWh.code}`, "Main Store & Rejected/Quarantine ready");

      const itemKey = masterListKey({
        productName: DEMO_KEYS.ITEM_NAME,
        brand: DEMO_KEYS.ITEM_BRAND,
        modelNumber: DEMO_KEYS.ITEM_MODEL,
      });
      let masterItem = await MasterList.findOne({
        where: {
          [Op.or]: [{ itemCode: DEMO_KEYS.ITEM_CODE }, { itemKey }],
        },
        transaction: outerTx,
      });
      if (!masterItem) {
        masterItem = await MasterList.create(
          {
            itemCode: DEMO_KEYS.ITEM_CODE,
            productName: DEMO_KEYS.ITEM_NAME,
            brand: DEMO_KEYS.ITEM_BRAND,
            modelNumber: DEMO_KEYS.ITEM_MODEL,
            hsnCode: "84248990",
            productCategory: "Sprinkler System",
            itemGroup: "Fire Suppression",
            itemType: "Stock Material",
            unit: "Nos",
            gstRate: 18,
            labourAndInstallationCharges: 150,
            gstForLabourAndInstallationCharges: 18,
            isStockItem: true,
            reorderLevel: 20,
            reorderQty: 50,
            defaultPurchaseRate: 1000,
            valuationMethod: "WEIGHTED_AVG",
            itemKey,
            createdBy: actingUserId,
          },
          { transaction: outerTx }
        );
        record("Inventory (Item Master)", "CREATED", `${masterItem.itemCode} (#${masterItem.id})`, `${masterItem.productName} @ Rs 1,000`);
      } else {
        record("Inventory (Item Master)", "SKIPPED", `${masterItem.itemCode} (#${masterItem.id})`, "Demo stock item already exists");
      }

      // ------------------------------------------------------------------
      // 3. Prospects (Prospect + Project Entity + Tower + Floor + Unit + Room)
      // ------------------------------------------------------------------
      let prospect = await Prospect.findOne({
        where: { companyId, companyName: DEMO_KEYS.PROSPECT_COMPANY },
        transaction: outerTx,
      });
      let prospectCreatedNow = false;
      if (!prospect) {
        const prospectId = await prospectService.createProspect(
          {
            prospect: {
              companyId,
              prospectType: "Builder / Developer",
              companyName: DEMO_KEYS.PROSPECT_COMPANY,
              contactPerson: "Rajesh Deshmukh",
              designation: "VP Projects",
              mobile: "9822011223",
              email: "rajesh@apexhorizon.in",
              registeredAddress: "Survey 42, Baner High Street",
              city: "Pune",
              state: "Maharashtra",
              pinCode: "411045",
              country: "India",
              builderProjectName: DEMO_KEYS.PROSPECT_PROJECT_NAME,
              builderProjectType: "Commercial IT Park",
              remarks: "End-to-end demo fire protection prospect",
            },
            project: {
              projectName: DEMO_KEYS.PROSPECT_PROJECT_NAME,
              projectType: "Commercial",
              projectStatus: "Ongoing",
              gstin: "27AABCA9988K1Z2",
              pan: "AABCA9988K",
              projectLocation: "Baner High Street, Pune",
              city: "Pune",
              state: "Maharashtra",
              pincode: "411045",
              contactPerson: "Rajesh Deshmukh",
              email: "projects@apexhorizon.in",
              mobile: "9822011223",
              fireAuthority: "PMRDA Fire Dept",
              fireRequirements: "Automatic sprinkler protection across commercial floors",
              towers: [
                {
                  towerName: DEMO_KEYS.TOWER_NAME,
                  occupancy: "Commercial",
                  status: "Under Construction",
                  heightM: 45,
                  floors: 2,
                  basements: 1,
                  podiums: 1,
                  builtUpArea: 25000,
                },
              ],
            },
          },
          actingUser
        );
        prospect = await Prospect.findByPk(prospectId, { transaction: outerTx });
        prospectCreatedNow = true;
      }

      const prospectProject = await ProspectProject.findOne({
        where: { prospectId: prospect.id },
        order: [["id", "ASC"]],
        transaction: outerTx,
      });
      const tower = await ProspectTower.findOne({
        where: { prospectProjectId: prospectProject.id, towerName: DEMO_KEYS.TOWER_NAME },
        transaction: outerTx,
      });

      // Ensure at least one upper floor, unit type, unit and room exist for BOQ assignment
      let floor1 = await ProspectTowerFloor.findOne({
        where: { towerId: tower.id, floorZone: "UPPER" },
        order: [["floorNo", "ASC"]],
        transaction: outerTx,
      });
      if (!floor1) {
        const typicalType = await MasterDropdownValue.findOne({
          where: { typeCode: MASTER_TYPE_CODES.FLOOR_TYPE, name: "TYPICAL" },
          transaction: outerTx,
        });
        floor1 = await ProspectTowerFloor.create(
          {
            towerId: tower.id,
            floorNo: 1,
            floorType: typicalType?.name || "TYPICAL",
            floorTypeId: typicalType.id,
            floorZone: "UPPER",
            floorLabel: "1",
            entryMode: "DETAILED",
            remarks: "Typical Commercial Office Floor",
          },
          { transaction: outerTx }
        );
      }

      let unitType = await UnitType.findOne({
        where: { prospectProjectId: prospectProject.id, code: "OFF-1" },
        transaction: outerTx,
      });
      if (!unitType) {
        unitType = await UnitType.create(
          {
            prospectProjectId: prospectProject.id,
            code: "OFF-1",
            name: "Commercial Office Suite",
            category: "COMMERCIAL",
            layoutKind: "SIMPLE",
            levels: 1,
            combinesCount: 1,
            isCommonArea: false,
          },
          { transaction: outerTx }
        );
      }

      let unit = await ProspectUnit.findOne({
        where: { towerId: tower.id, unitNo: "101" },
        transaction: outerTx,
      });
      if (!unit) {
        unit = await ProspectUnit.create(
          {
            towerId: tower.id,
            floorId: floor1.id,
            unitTypeId: unitType.id,
            unitNo: "101",
            positionNo: 1,
            positionSpan: 1,
            status: "PLANNED",
          },
          { transaction: outerTx }
        );
      }

      let room = await ProspectUnitRoom.findOne({
        where: { unitId: unit.id },
        order: [["id", "ASC"]],
        transaction: outerTx,
      });
      if (!room) {
        const hallType = await MasterDropdownValue.findOne({
          where: { typeCode: MASTER_TYPE_CODES.ROOM_TYPE, name: { [Op.in]: ["Hall", "Common Area"] } },
          order: [["id", "ASC"]],
          transaction: outerTx,
        });
        room = await ProspectUnitRoom.create(
          {
            unitId: unit.id,
            roomTypeId: hallType.id,
            name: "Office Bay 101",
            levelNo: 1,
            sortOrder: 1,
          },
          { transaction: outerTx }
        );
      }

      record(
        "Prospects",
        prospectCreatedNow ? "CREATED" : "SKIPPED",
        `${prospect.prospectCode} (#${prospect.id})`,
        `${prospect.companyName} -> ${prospectProject.projectName} -> ${tower.towerName} (Unit ${unit.unitNo})`
      );

      // ------------------------------------------------------------------
      // 4. Design & Drawings (Document attached to Prospect & Tower)
      // ------------------------------------------------------------------
      let drawingDoc = await Document.findOne({
        where: { ownerType: "prospect", ownerId: prospect.id, fileName: DEMO_KEYS.DRAWING_FILE },
        attributes: ["id", "fileName", "version"],
        transaction: outerTx,
      });
      if (!drawingDoc) {
        const drawingBuf = buildSamplePdfBuffer("Apex Crest Tower A - Sprinkler Layout Drawing");
        drawingDoc = await Document.create(
          {
            ownerType: "prospect",
            ownerId: prospect.id,
            towerId: tower.id,
            category: "Drawing",
            fileName: DEMO_KEYS.DRAWING_FILE,
            document: drawingBuf,
            documentContentType: "application/pdf",
            version: 1,
            remarks: "Issued for BOQ sprinkler head take-off",
            uploadedBy: actingUserId,
          },
          { transaction: outerTx }
        );
        await ActivityLog.create(
          {
            entityType: "prospect",
            entityId: prospect.id,
            action: ACTIVITY_ACTIONS.DOCUMENT_UPLOADED,
            details: `Uploaded drawing ${DEMO_KEYS.DRAWING_FILE} for ${tower.towerName}`,
            performedBy: actingUserId,
          },
          { transaction: outerTx }
        );
        record("Design & Drawings", "CREATED", `${drawingDoc.fileName} (#${drawingDoc.id})`, `Linked to ${prospect.prospectCode} / ${tower.towerName}`);
      } else {
        record("Design & Drawings", "SKIPPED", `${drawingDoc.fileName} (#${drawingDoc.id})`, "Demo drawing already exists");
      }

      // ------------------------------------------------------------------
      // 5. BOQ & Estimation (Room qty -> Pricing -> Send -> Approve)
      // ------------------------------------------------------------------
      let estimation = await ProspectEstimation.findOne({
        where: { towerId: tower.id },
        include: [{ association: "items" }],
        order: [["version", "DESC"]],
        transaction: outerTx,
      });
      if (!estimation) {
        const estId = await prospectEstimationService.createEstimation(
          {
            prospectProjectId: prospectProject.id,
            towerId: tower.id,
            remarks: "Sprinkler System BOQ for Tower A (50 Nos)",
            rooms: [{ roomId: room.id, items: [{ masterListId: masterItem.id, quantity: 50 }] }],
          },
          actingUserId
        );
        await prospectEstimationService.updatePrices(
          estId,
          [
            {
              masterListId: masterItem.id,
              unitPrice: 1450,
              gstRate: 18,
              labourInstallationCharge: 150,
              labourInstallationGstPercent: 18,
            },
          ],
          actingUserId
        );
        await prospectEstimationService.sendEstimation(estId, actingUserId);
        await prospectEstimationService.approveEstimation(estId, actingUserId);
        estimation = await ProspectEstimation.findByPk(estId, {
          include: [{ association: "items" }],
          transaction: outerTx,
        });
        record(
          "BOQ & Estimation",
          "CREATED",
          `${estimation.estimationCode} (#${estimation.id})`,
          `Status: ${estimation.status}, Grand Total: Rs ${Number(estimation.grandTotal).toFixed(2)}`
        );
      } else {
        record("BOQ & Estimation", "SKIPPED", `${estimation.estimationCode} (#${estimation.id})`, "Tower BOQ estimation already exists");
      }

      // ------------------------------------------------------------------
      // 6a. Project Tower Quotation (ACCEPTED, required for Prospect -> Project conversion)
      // ------------------------------------------------------------------
      let towerQuotation = await Quotation.findOne({
        where: { towerId: tower.id },
        include: [{ association: "items" }],
        order: [["id", "DESC"]],
        transaction: outerTx,
      });
      if (!towerQuotation) {
        const estItem = estimation.items.find((i) => i.lineType === "ITEM");
        const prefix = `QT-${new Date().getFullYear()}-`;
        const quotationNo = await nextPrefixedYearNo(Quotation, "quotationNo", prefix, 4, outerTx);
        const warrantyMaster = await MasterDropdownValue.findOne({
          where: { typeCode: MASTER_TYPE_CODES.WARRANTY_STARTS_FROM },
          order: [["id", "ASC"]],
          transaction: outerTx,
        });
        const incScope = await MasterDropdownValue.findOne({
          where: { typeCode: MASTER_TYPE_CODES.SCOPE_INCLUSION },
          order: [["id", "ASC"]],
          transaction: outerTx,
        });
        const excScope = await MasterDropdownValue.findOne({
          where: { typeCode: MASTER_TYPE_CODES.SCOPE_EXCLUSION },
          order: [["id", "ASC"]],
          transaction: outerTx,
        });

        towerQuotation = await Quotation.create(
          {
            quotationNo,
            revision: 1,
            quotationCode: `${quotationNo}-R1`,
            previousQuotationId: null,
            prospectId: prospect.id,
            prospectProjectId: prospectProject.id,
            towerId: tower.id,
            estimationId: estimation.id,
            companyId,
            title: DEMO_KEYS.QUOTATION_TITLE,
            status: "ACCEPTED",
            quotationDate: today,
            validUntil: addDaysISO(today, 30),
            estimationCode: estimation.estimationCode,
            estimationVersion: estimation.version,
            estimationTotal: estimation.grandTotal,
            subTotal: estimation.subTotal,
            gstTotal: estimation.gstTotal,
            labourTotal: estimation.labourTotal,
            discountAmount: 0,
            grandTotal: estimation.grandTotal,
            deliveryPeriodValue: 4,
            deliveryPeriodUnit: "WEEKS",
            deliveryLocation: "Baner High Street, Pune",
            mobilisationDays: 7,
            executionPeriodValue: 6,
            executionPeriodUnit: "WEEKS",
            warrantyMonths: 12,
            warrantyStartsFromId: warrantyMaster?.id || null,
            warrantyStartsFrom: warrantyMaster?.name || "Date of testing & commissioning",
            defectLiabilityMonths: 12,
            sentAt: new Date(),
            sentBy: actingUserId,
            acceptedAt: new Date(),
            acceptedBy: actingUserId,
            remarks: "Accepted Tower A quotation for conversion",
            createdBy: actingUserId,
          },
          { transaction: outerTx }
        );

        await QuotationItem.create(
          {
            quotationId: towerQuotation.id,
            estimationItemId: estItem.id,
            lineType: "ITEM",
            masterListId: masterItem.id,
            itemCode: estItem.itemCode,
            name: estItem.name,
            brand: estItem.brand,
            modelNumber: estItem.modelNumber,
            hsnCode: estItem.hsnCode,
            unit: estItem.unit,
            quantity: estItem.quantity,
            unitPrice: estItem.unitPrice,
            gstRate: estItem.gstRate,
            taxableAmount: estItem.taxableAmount,
            gstAmount: estItem.gstAmount,
            labourInstallationCharge: estItem.labourInstallationCharge,
            labourInstallationAmount: estItem.labourInstallationAmount,
            labourInstallationGstPercent: estItem.labourInstallationGstPercent,
            labourInstallationGstAmount: estItem.labourInstallationGstAmount,
            totalPrice: estItem.totalPrice,
            sortOrder: 1,
          },
          { transaction: outerTx }
        );

        const grandTotal = round2(towerQuotation.grandTotal);
        await QuotationPaymentTerm.bulkCreate(
          [
            { quotationId: towerQuotation.id, milestoneName: "Advance with PO", percent: 30, amount: round2(grandTotal * 0.3), sortOrder: 1 },
            { quotationId: towerQuotation.id, milestoneName: "Against Delivery & Installation", percent: 70, amount: round2(grandTotal - round2(grandTotal * 0.3)), sortOrder: 2 },
          ],
          { transaction: outerTx }
        );
        const scopes = [];
        if (incScope) scopes.push({ quotationId: towerQuotation.id, scopeType: "INCLUSION", masterDropdownId: incScope.id, name: incScope.name, sortOrder: 1 });
        if (excScope) scopes.push({ quotationId: towerQuotation.id, scopeType: "EXCLUSION", masterDropdownId: excScope.id, name: excScope.name, sortOrder: 2 });
        if (scopes.length) await QuotationScope.bulkCreate(scopes, { transaction: outerTx });
        await QuotationTerm.bulkCreate(
          [
            { quotationId: towerQuotation.id, termNo: 1, termText: "Taxes as applicable on date of dispatch." },
            { quotationId: towerQuotation.id, termNo: 2, termText: "Free safe storage to be provided by client at site." },
          ],
          { transaction: outerTx }
        );

        await ActivityLog.create(
          {
            entityType: "prospect",
            entityId: prospect.id,
            action: ACTIVITY_ACTIONS.QUOTATION_ACCEPTED,
            details: `Quotation ${towerQuotation.quotationCode} (${tower.towerName}) accepted`,
            performedBy: actingUserId,
          },
          { transaction: outerTx }
        );

        towerQuotation = await Quotation.findByPk(towerQuotation.id, {
          include: [{ association: "items" }],
          transaction: outerTx,
        });
        record("Prospect Quotation", "CREATED", `${towerQuotation.quotationCode} (#${towerQuotation.id})`, `ACCEPTED (Rs ${grandTotal.toFixed(2)})`);
      } else {
        record("Prospect Quotation", "SKIPPED", `${towerQuotation.quotationCode} (#${towerQuotation.id})`, "Tower quotation already exists");
      }

      // ------------------------------------------------------------------
      // 7. Conversion -> Client & Project
      // ------------------------------------------------------------------
      let client = await Client.findOne({
        where: { companyId, sourceProspectId: prospect.id },
        transaction: outerTx,
      });
      let project = await Project.findOne({
        where: { companyId, sourceTowerId: tower.id },
        transaction: outerTx,
      });

      if (!client || !project) {
        const conv = await prospectConversionService.convertProspect(prospect.id, actingUser, [tower.id]);
        const convClient = conv.clients[0];
        client = await Client.findByPk(convClient.id, { transaction: outerTx });
        project = await Project.findByPk(convClient.projects[0].id, { transaction: outerTx });
        record("Clients", "CREATED", `${client.clientCode} (#${client.id})`, `Converted from ${prospect.prospectCode}: ${client.name}`);
        record("Projects", "CREATED", `${project.code} (#${project.id})`, `${project.name} (Status: ${project.status})`);
      } else {
        record("Clients", "SKIPPED", `${client.clientCode} (#${client.id})`, "Converted client already exists");
        record("Projects", "SKIPPED", `${project.code} (#${project.id})`, "Converted project already exists");
      }

      // ------------------------------------------------------------------
      // 6b. Quotations Page (Direct Quotation for the converted Client)
      // ------------------------------------------------------------------
      let directQuotation = await DirectQuotation.findOne({
        where: { companyId, clientId: client.id, title: DEMO_KEYS.DIRECT_QUOTATION_TITLE },
        transaction: outerTx,
      });
      if (!directQuotation) {
        const dqPrefix = `DQT-${new Date().getFullYear()}-`;
        const dqNo = await nextPrefixedYearNo(DirectQuotation, "quotationNo", dqPrefix, 4, outerTx);
        const dqCalc = calculateDocumentTotals(
          [{ itemId: masterItem.id, qty: 10, rate: 1450, discountPercent: 0, gstRate: Number(masterItem.gstRate || 18) }],
          { isIntraState: true }
        );
        const dqLine = dqCalc.lines[0];
        const incScope = await MasterDropdownValue.findOne({
          where: { typeCode: MASTER_TYPE_CODES.SCOPE_INCLUSION },
          order: [["id", "ASC"]],
          transaction: outerTx,
        });
        const warrantyMaster = await MasterDropdownValue.findOne({
          where: { typeCode: MASTER_TYPE_CODES.WARRANTY_STARTS_FROM },
          order: [["id", "ASC"]],
          transaction: outerTx,
        });

        directQuotation = await DirectQuotation.create(
          {
            quotationNo: dqNo,
            revision: 1,
            quotationCode: `${dqNo}-R1`,
            previousQuotationId: null,
            companyId,
            clientId: client.id,
            clientName: client.name,
            clientLegalName: client.legalName,
            clientContactPerson: client.contactPerson,
            clientMobile: client.mobile,
            clientEmail: client.email,
            clientGstin: client.gstin,
            clientStateCode: "27",
            clientBillingAddress: client.billingAddress,
            siteAddress: project.location,
            title: DEMO_KEYS.DIRECT_QUOTATION_TITLE,
            status: "SENT",
            quotationDate: today,
            validUntil: addDaysISO(today, 30),
            companyStateCode: "27",
            taxType: "INTRA_STATE",
            subTotal: dqCalc.subtotal,
            cgstTotal: dqCalc.cgstTotal,
            sgstTotal: dqCalc.sgstTotal,
            igstTotal: dqCalc.igstTotal,
            gstTotal: round2(dqCalc.cgstTotal + dqCalc.sgstTotal + dqCalc.igstTotal),
            grandTotal: dqCalc.grandTotal,
            deliveryPeriodValue: 2,
            deliveryPeriodUnit: "WEEKS",
            deliveryLocation: project.location,
            warrantyMonths: 12,
            warrantyStartsFromId: warrantyMaster?.id || null,
            warrantyStartsFrom: warrantyMaster?.name || "Date of supply",
            defectLiabilityMonths: 6,
            sentAt: new Date(),
            sentBy: actingUserId,
            remarks: "Direct spare parts quotation on Quotations page",
            createdBy: actingUserId,
          },
          { transaction: outerTx }
        );

        await DirectQuotationItem.create(
          {
            quotationId: directQuotation.id,
            lineType: "ITEM",
            masterListId: masterItem.id,
            itemCode: masterItem.itemCode,
            name: masterItem.productName,
            brand: masterItem.brand,
            modelNumber: masterItem.modelNumber,
            hsnCode: masterItem.hsnCode,
            unit: masterItem.unit,
            quantity: dqLine.qty,
            unitPrice: dqLine.rate,
            gstRate: dqLine.gstRate,
            taxableAmount: dqLine.taxableAmount,
            cgstAmount: dqLine.cgstAmount,
            sgstAmount: dqLine.sgstAmount,
            igstAmount: dqLine.igstAmount,
            gstAmount: round2(dqLine.cgstAmount + dqLine.sgstAmount + dqLine.igstAmount),
            totalPrice: dqLine.lineTotal,
            sortOrder: 1,
          },
          { transaction: outerTx }
        );
        await DirectQuotationPaymentTerm.create(
          { quotationId: directQuotation.id, milestoneName: "100% Against Delivery", percent: 100, amount: dqCalc.grandTotal, sortOrder: 1 },
          { transaction: outerTx }
        );
        if (incScope) {
          await DirectQuotationScope.create(
            { quotationId: directQuotation.id, scopeType: "INCLUSION", masterDropdownId: incScope.id, name: incScope.name, sortOrder: 1 },
            { transaction: outerTx }
          );
        }
        await DirectQuotationTerm.create(
          { quotationId: directQuotation.id, termNo: 1, termText: "Delivery within 2 weeks from confirmed order." },
          { transaction: outerTx }
        );
        record("Quotations (Direct)", "CREATED", `${directQuotation.quotationCode} (#${directQuotation.id})`, `SENT to ${client.name}, Rs ${Number(directQuotation.grandTotal).toFixed(2)}`);
      } else {
        record("Quotations (Direct)", "SKIPPED", `${directQuotation.quotationCode} (#${directQuotation.id})`, "Direct quotation already exists");
      }

      // ------------------------------------------------------------------
      // 8. Client PO + Client Document -> Sales Order -> Contractor & Work Order
      // ------------------------------------------------------------------
      let clientPo = await ClientPurchaseOrder.findOne({
        where: { clientId: client.id, quotationId: towerQuotation.id },
        transaction: outerTx,
      });
      if (!clientPo) {
        const qItem = towerQuotation.items[0];
        const poPdf = buildSamplePdfBuffer(`Client PO ${DEMO_KEYS.CLIENT_PO_NUMBER} - ${client.name}`);
        const cpoId = await clientPurchaseOrderService.create(
          {
            clientId: client.id,
            quotationSource: "PROJECT",
            quotationId: towerQuotation.id,
            clientPoNumber: DEMO_KEYS.CLIENT_PO_NUMBER,
            clientPoDate: today,
            receivedOn: today,
            deliveryLocation: project.location,
            remarks: "Client PO for Tower A Fire Sprinkler Supply & Installation",
            items: [{ lineKey: `Q${qItem.id}`, quantity: Number(qItem.quantity) }],
          },
          {
            originalname: "Client-PO-AHB-2026-001.pdf",
            mimetype: "application/pdf",
            size: poPdf.length,
            buffer: poPdf,
          },
          actingUserId
        );
        clientPo = await ClientPurchaseOrder.findByPk(cpoId, { transaction: outerTx });
        const docCount = await ClientDocument.count({ where: { purchaseOrderId: clientPo.id }, transaction: outerTx });
        record("Clients (PO & Document)", "CREATED", `${clientPo.poCode} / ${clientPo.clientPoNumber}`, `${docCount} client document linked`);
      } else {
        record("Clients (PO & Document)", "SKIPPED", `${clientPo.poCode} / ${clientPo.clientPoNumber}`, "Client PO already exists");
      }

      let salesOrder = await SalesOrder.findOne({
        where: { clientId: client.id, purchaseOrderId: clientPo.id },
        include: [{ association: "items" }],
        transaction: outerTx,
      });
      if (!salesOrder) {
        const soId = await salesOrderService.create(
          {
            purchaseOrderId: clientPo.id,
            soDate: today,
            paymentTerm: "30 Days Credit",
            billingName: client.name,
            billingAddress: client.billingAddress || project.location || "Baner High Street, Pune",
            billingGstin: client.gstin || "27AABCA9988K1Z2",
            contactPerson: client.contactPerson || "Rajesh Deshmukh",
            shippingName: client.name,
            shippingAddress: project.location || "Baner High Street, Pune",
            destination: "Pune",
            remarks: "Confirmed Sales Order for Apex Crest Commercial Park Tower A",
          },
          actingUserId
        );
        await salesOrderService.confirm(soId, actingUserId);
        salesOrder = await SalesOrder.findByPk(soId, {
          include: [{ association: "items" }],
          transaction: outerTx,
        });
        record("Sales Orders", "CREATED", `${salesOrder.soNumber} (#${salesOrder.id})`, `Status: ${salesOrder.status}, Total: Rs ${Number(salesOrder.grandTotal).toFixed(2)}`);
      } else {
        record("Sales Orders", "SKIPPED", `${salesOrder.soNumber} (#${salesOrder.id})`, "Sales Order already exists");
      }
      const soItem = salesOrder.items.find((i) => i.lineType === "ITEM");

      let contractor = await Contractor.findOne({
        where: { name: DEMO_KEYS.CONTRACTOR_NAME },
        transaction: outerTx,
      });
      if (!contractor) {
        const createdContractor = await contractorService.create(
          {
            name: DEMO_KEYS.CONTRACTOR_NAME,
            contactPerson: "Vikram Pawar",
            phone: "9823055667",
            email: "vikram@shaktifire.in",
            gstin: "27AADCS1234F1Z9",
            stateCode: "27",
            pan: "AADCS1234F",
            addressLine1: "Plot 18, Chinchwad MIDC",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411019",
            workType: "Fire Sprinkler & Hydrant Installation",
            paymentTermsDays: 30,
            status: "ACTIVE",
          },
          actingUserId
        );
        contractor = createdContractor?.id
          ? createdContractor
          : await Contractor.findByPk(createdContractor, { transaction: outerTx });
        record("Contractors", "CREATED", `${contractor.contractorCode} (#${contractor.id})`, contractor.name);
      } else {
        record("Contractors", "SKIPPED", `${contractor.contractorCode} (#${contractor.id})`, "Demo contractor already exists");
      }

      let workOrder = await WorkOrder.findOne({
        where: { salesOrderId: salesOrder.id },
        transaction: outerTx,
      });
      if (!workOrder) {
        const woId = await workOrderService.create(
          {
            salesOrderId: salesOrder.id,
            issuedToType: "INSTALLATION_CONTRACTOR",
            contractorId: contractor.id,
            rateType: "ITEM_RATE",
            woDate: today,
            startDate: today,
            completionDate: addDaysISO(today, 30),
            workLocation: project.location || "Baner High Street, Pune",
            siteContactName: "Rajesh Deshmukh",
            siteContactPhone: "9822011223",
            scopeOfWork: "Installation & hydro-testing of upright sprinkler heads on Tower A",
            gstRate: 18,
            retentionPercent: 5,
            tdsPercent: 2,
            items: [
              {
                salesOrderItemId: soItem.id,
                quantity: 50,
                installRate: 120,
                wastagePercent: 2,
                issueRate: 1000,
              },
            ],
          },
          actingUserId
        );
        await workOrderService.submit(woId, actingUserId);
        await workOrderService.approve(woId, {}, actingUserId);
        workOrder = await WorkOrder.findByPk(woId, { transaction: outerTx });
        record("Work Orders", "CREATED", `${workOrder.woNumber} (#${workOrder.id})`, `Status: ${workOrder.status}, Contractor: ${contractor.name}`);
      } else {
        record("Work Orders", "SKIPPED", `${workOrder.woNumber} (#${workOrder.id})`, "Work order already exists");
      }

      // ------------------------------------------------------------------
      // 9. Inventory (Site Warehouse) & Procurement Chain
      // ------------------------------------------------------------------
      let siteWh = await Warehouse.findOne({
        where: { companyId, code: DEMO_KEYS.SITE_WH_CODE },
        transaction: outerTx,
      });
      if (!siteWh) {
        siteWh = await warehouseService.createWarehouse(
          companyId,
          {
            name: "Apex Crest Site Store",
            code: DEMO_KEYS.SITE_WH_CODE,
            type: "SITE",
            projectId: project.id,
            address: "Baner High Street, Pune",
            status: "ACTIVE",
          },
          actingUser
        );
        record("Inventory (Site Warehouse)", "CREATED", `${siteWh.code} (#${siteWh.id})`, `${siteWh.name} linked to ${project.code}`);
      } else {
        record("Inventory (Site Warehouse)", "SKIPPED", `${siteWh.code} (#${siteWh.id})`, "Site warehouse already exists");
      }

      let supplier = await Supplier.findOne({
        where: { name: DEMO_KEYS.SUPPLIER_NAME },
        transaction: outerTx,
      });
      if (!supplier) {
        supplier = await supplierService.createSupplier(
          {
            name: DEMO_KEYS.SUPPLIER_NAME,
            contactPerson: "Suresh Kulkarni",
            phone: "9890123456",
            email: "sales@metrofire.in",
            gstin: "27AAACM4455L1Z8",
            stateCode: "27",
            pan: "AAACM4455L",
            addressLine1: "MIDC Bhosari, Sector 7",
            city: "Pune",
            state: "Maharashtra",
            pincode: "411026",
            paymentTermsDays: 30,
            status: "ACTIVE",
          },
          actingUser
        );
        record("Procurement (Supplier)", "CREATED", `${supplier.supplierCode} (#${supplier.id})`, supplier.name);
      } else {
        record("Procurement (Supplier)", "SKIPPED", `${supplier.supplierCode} (#${supplier.id})`, "Demo supplier already exists");
      }

      let pr = await PurchaseRequisition.findOne({
        where: { companyId, projectId: project.id },
        include: [{ association: "items" }],
        transaction: outerTx,
      });
      if (!pr) {
        const prId = await purchaseRequisitionService.createRequisition(
          companyId,
          {
            projectId: project.id,
            requiredByDate: addDaysISO(today, 14),
            remarks: `Initial batch PR against ${salesOrder.soNumber}`,
            items: [
              {
                itemId: masterItem.id,
                salesOrderId: salesOrder.id,
                salesOrderItemId: soItem.id,
                qty: 20,
                unit: masterItem.unit,
                notes: "Floor 1 & Testing batch",
              },
            ],
          },
          actingUser
        );
        await purchaseRequisitionService.submitRequisition(companyId, prId, actingUser);
        await purchaseRequisitionService.approveRequisition(companyId, prId, actingUser);
        pr = await PurchaseRequisition.findByPk(prId, {
          include: [{ association: "items" }],
          transaction: outerTx,
        });
        record("Procurement (Purchase Requisition)", "CREATED", `${pr.prNumber} (#${pr.id})`, `20 Nos requested for ${project.code}`);
      } else {
        record("Procurement (Purchase Requisition)", "SKIPPED", `${pr.prNumber} (#${pr.id})`, "Project requisition already exists");
      }
      const prItem = pr.items[0];

      let po = await PurchaseOrder.findOne({
        where: { companyId, supplierId: supplier.id, projectId: project.id },
        include: [{ association: "items" }],
        transaction: outerTx,
      });
      if (!po) {
        const poId = await purchaseOrderService.createFromRequisition(
          companyId,
          pr.id,
          {
            supplierId: supplier.id,
            orderDate: today,
            expectedDate: addDaysISO(today, 7),
            paymentTermsDays: 30,
            deliveryAddress: `${mainWh.name}, ${company.city || "Pune"}`,
            termsText: "Supply with test certificates & tax invoice.",
            items: [
              {
                prItemId: prItem.id,
                orderedQty: 20,
                rate: 1000,
                discountPercent: 0,
                gstRate: 18,
              },
            ],
          },
          actingUser
        );
        await purchaseOrderService.submitPurchaseOrder(companyId, poId, actingUser);
        await purchaseOrderService.approvePurchaseOrder(companyId, poId, actingUser);
        po = await PurchaseOrder.findByPk(poId, {
          include: [{ association: "items" }],
          transaction: outerTx,
        });
        record("Procurement (Purchase Order)", "CREATED", `${po.poNumber} (#${po.id})`, `20 Nos @ Rs 1,000 + 18% GST = Rs ${Number(po.grandTotal).toFixed(2)}`);
      } else {
        record("Procurement (Purchase Order)", "SKIPPED", `${po.poNumber} (#${po.id})`, "Purchase Order already exists");
      }
      const poItem = po.items[0];

      // ------------------------------------------------------------------
      // 10. Inventory & GRN: GRN (18 accepted + 2 rejected -> ledger + auto-reservation)
      // ------------------------------------------------------------------
      let grnCreatedNow = false;
      let grn = await Grn.findOne({
        where: { companyId, poId: po.id },
        include: [{ association: "items" }],
        transaction: outerTx,
      });
      if (!grn) {
        grnCreatedNow = true;
        const rejectReason = await MasterDropdownValue.findOne({
          where: { typeCode: MASTER_TYPE_CODES.REJECTION_REASON },
          order: [["id", "ASC"]],
          transaction: outerTx,
        });
        const challanPdf = buildSamplePdfBuffer(`Delivery Challan ${DEMO_KEYS.CHALLAN_NO}`);
        const grnId = await grnService.createDraft(
          companyId,
          {
            poId: po.id,
            postingDate: today,
            supplierChallanNo: DEMO_KEYS.CHALLAN_NO,
            challanDate: today,
            vehicleNo: "MH14AB4567",
            acceptedWarehouseId: mainWh.id,
            rejectedWarehouseId: rejWh.id,
            remarks: "Received 20 Nos; 18 accepted to Main Store, 2 damaged in transit quarantined",
            items: [
              {
                poItemId: poItem.id,
                receivedQty: 20,
                acceptedQty: 18,
                rejectedQty: 2,
                rejectReasonId: rejectReason.id,
                rejectRemarks: "Glass bulb cracked in carton",
              },
            ],
          },
          { originalname: "Challan-MFE-001.pdf", mimetype: "application/pdf", buffer: challanPdf },
          actingUser
        );
        await grnService.submit(companyId, grnId, actingUser);
        grn = await Grn.findByPk(grnId, {
          include: [{ association: "items" }],
          transaction: outerTx,
        });
        record("Inventory (GRN)", "CREATED", `${grn.grnNumber} (#${grn.id})`, "Received 20: Accepted 18 (Main Store) + Rejected 2 (Quarantine)");
      } else {
        record("Inventory (GRN)", "SKIPPED", `${grn.grnNumber} (#${grn.id})`, "GRN already exists");
      }
      const grnItem = grn.items[0];

      // ------------------------------------------------------------------
      // 11. Inventory: Purchase Return (return 2 rejected, no replacement -> PO closes short)
      // ------------------------------------------------------------------
      let purchaseReturn = await PurchaseReturn.findOne({
        where: { companyId, grnId: grn.id },
        transaction: outerTx,
      });
      if (!purchaseReturn) {
        const prtId = await purchaseReturnService.createDraft(
          companyId,
          {
            grnId: grn.id,
            returnDate: today,
            warehouseId: rejWh.id,
            reason: "Returning 2 transit-damaged sprinkler heads from Quarantine store",
            transporterVehicle: "MH14CD8899",
            items: [
              {
                grnItemId: grnItem.id,
                qty: 2,
                sourceBucket: "REJECTED",
                replacementExpected: false,
              },
            ],
          },
          actingUser
        );
        await purchaseReturnService.submit(companyId, prtId, actingUser);
        purchaseReturn = await PurchaseReturn.findByPk(prtId, { transaction: outerTx });
        record("Inventory (Purchase Return)", "CREATED", `${purchaseReturn.returnNumber} (#${purchaseReturn.id})`, "Returned 2 rejected units; PO closed short cleanly");
      } else {
        record("Inventory (Purchase Return)", "SKIPPED", `${purchaseReturn.returnNumber} (#${purchaseReturn.id})`, "Purchase return already exists");
      }

      // ------------------------------------------------------------------
      // 12. Procurement: Supplier Invoice (3-way matched on 18 accepted) + Debit Note
      // ------------------------------------------------------------------
      let purchaseInvoice = await PurchaseInvoice.findOne({
        where: { companyId, poId: po.id },
        transaction: outerTx,
      });
      if (!purchaseInvoice) {
        const invPdf = buildSamplePdfBuffer(`Supplier Invoice ${DEMO_KEYS.SUPPLIER_INVOICE_NO}`);
        const invId = await purchaseInvoiceService.createInvoice(
          companyId,
          {
            poId: po.id,
            supplierInvoiceNo: DEMO_KEYS.SUPPLIER_INVOICE_NO,
            supplierInvoiceDate: today,
            dueDate: addDaysISO(today, 30),
            items: [
              {
                itemId: masterItem.id,
                poItemId: poItem.id,
                grnItemId: grnItem.id,
                billedQty: 18,
                rate: 1000,
                gstRate: 18,
              },
            ],
          },
          { originalname: "Supplier-Inv-MFE-001.pdf", mimetype: "application/pdf", buffer: invPdf },
          actingUser
        );
        await purchaseInvoiceService.approveInvoice(companyId, invId, actingUser);
        purchaseInvoice = await PurchaseInvoice.findByPk(invId, { transaction: outerTx });
        record(
          "Procurement (Supplier Invoice)",
          "CREATED",
          `${purchaseInvoice.invoiceNumber} (#${purchaseInvoice.id})`,
          `3-way ${purchaseInvoice.matchStatus}, ${purchaseInvoice.status}, Total: Rs ${Number(purchaseInvoice.grandTotal).toFixed(2)}`
        );
      } else {
        record("Procurement (Supplier Invoice)", "SKIPPED", `${purchaseInvoice.invoiceNumber} (#${purchaseInvoice.id})`, "Supplier invoice already exists");
      }

      let debitNote = await DebitNote.findOne({
        where: { companyId, purchaseInvoiceId: purchaseInvoice.id },
        transaction: outerTx,
      });
      if (!debitNote) {
        const dnId = await debitNoteService.createDebitNote(
          companyId,
          {
            purchaseInvoiceId: purchaseInvoice.id,
            purchaseReturnId: purchaseReturn.id,
            date: today,
            reason: "Debit note adjustment for transit-damaged inspection & return handling (2 units)",
            items: [
              {
                itemId: masterItem.id,
                qty: 2,
                rate: 1000,
                gstRate: 18,
              },
            ],
          },
          actingUser
        );
        await debitNoteService.submitDebitNote(companyId, dnId, actingUser);
        debitNote = await DebitNote.findByPk(dnId, { transaction: outerTx });
        record("Procurement (Debit Note)", "CREATED", `${debitNote.dnNumber} (#${debitNote.id})`, `SUBMITTED for Rs ${Number(debitNote.total).toFixed(2)} (no stock change)`);
      } else {
        record("Procurement (Debit Note)", "SKIPPED", `${debitNote.dnNumber} (#${debitNote.id})`, "Debit note already exists");
      }

      // ------------------------------------------------------------------
      // 13. Inventory: Stock Reservation & Material Issue (Delivery Challan)
      // ------------------------------------------------------------------
      let reservation = await StockReservation.findOne({
        where: { companyId, projectId: project.id, itemId: masterItem.id, warehouseId: mainWh.id },
        order: [["id", "ASC"]],
        transaction: outerTx,
      });
      if (!reservation) {
        const resId = await reservationAndIssueService.createReservation(
          companyId,
          {
            projectId: project.id,
            itemId: masterItem.id,
            warehouseId: mainWh.id,
            qty: 18,
            remarks: `Reserved for ${project.code}`,
          },
          actingUser
        );
        reservation = await StockReservation.findByPk(resId, { transaction: outerTx });
        record("Inventory (Stock Reservation)", "CREATED", `Reservation #${reservation.id}`, `${round3(reservation.qty)} Nos reserved for ${project.code}`);
      } else {
        record(
          "Inventory (Stock Reservation)",
          grnCreatedNow ? "CREATED" : "SKIPPED",
          `Reservation #${reservation.id}`,
          grnCreatedNow
            ? `${round3(reservation.qty)} Nos auto-reserved from ${grn.grnNumber} for ${project.code}`
            : `Active reservation exists (${round3(reservation.qty)} Nos)`
        );
      }

      let materialIssue = await MaterialIssue.findOne({
        where: { companyId, projectId: project.id },
        order: [["id", "ASC"]],
        transaction: outerTx,
      });
      if (!materialIssue) {
        const miId = await reservationAndIssueService.createMaterialIssue(
          companyId,
          {
            projectId: project.id,
            warehouseId: mainWh.id,
            issueDate: today,
            issuedTo: `${contractor.name} (Site Floor 1)`,
            remarks: `Issued 6 Nos against reservation #${reservation.id} for Tower A Floor 1`,
            items: [
              {
                itemId: masterItem.id,
                reservationId: reservation.id,
                qty: 6,
              },
            ],
          },
          actingUser
        );
        await reservationAndIssueService.submitMaterialIssue(companyId, miId, actingUser);
        materialIssue = await MaterialIssue.findByPk(miId, { transaction: outerTx });
        record("Inventory (Material Issue)", "CREATED", `${materialIssue.issueNumber} (#${materialIssue.id})`, "Issued 6 Nos to project; Delivery Challan generated");
      } else {
        record("Inventory (Material Issue)", "SKIPPED", `${materialIssue.issueNumber} (#${materialIssue.id})`, "Material issue already exists");
      }

      // Snapshot final Stock Balance & Ledger count for summary clarity
      const balances = await StockBalance.findAll({
        where: { companyId, itemId: masterItem.id },
        include: [{ association: "warehouse", attributes: ["code", "name"] }],
        transaction: outerTx,
      });
      const ledgerCount = await StockLedgerEntry.count({
        where: { companyId, itemId: masterItem.id },
        transaction: outerTx,
      });
      const balText = balances.map((b) => `${b.warehouse?.code}: ${round3(b.qty)} Nos (Rs ${round2(b.stockValue)})`).join(" | ");
      record("Inventory (Stock Overview & Ledger)", "VERIFIED", `${ledgerCount} ledger entries`, balText || "Zero balance");
    });

    console.log("\n=== MV Techproducts Demo Seed Summary ===");
    for (const row of summary) {
      console.log(`[${row.action.padEnd(7)}] ${row.moduleName.padEnd(34)} | ${String(row.entity).padEnd(28)} | ${row.details}`);
    }
    console.log("========================================\n");
  } finally {
    sequelize.transaction = originalTransaction;
    await sequelize.close();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\n[seedDemoData] Failed and rolled back entire transaction:");
    console.error(err);
    process.exit(1);
  });
