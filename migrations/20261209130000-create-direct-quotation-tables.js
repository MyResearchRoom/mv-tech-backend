'use strict';

// Direct quotations: made for a client (new or existing) from Item Master items, with no
// prospect / BOQ. Kept apart from the prospect quotations (quotations table).
//   quotationNo    DQT-2026-0012     same for every revision
//   revision       1, 2, 3 ...
//   quotationCode  DQT-2026-0012-R2  unique
// The client's details are copied onto the quotation, so later edits to the client don't
// change a quotation already sent. GST is split CGST + SGST (same state) or IGST.

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
const userFk = (Sequelize) => ({
  type: Sequelize.INTEGER,
  allowNull: true,
  references: { model: 'users', key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: 'SET NULL',
});
const quotationFk = (Sequelize) => ({
  type: Sequelize.INTEGER,
  allowNull: false,
  references: { model: 'direct_quotations', key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: 'CASCADE',
});
const masterFk = (Sequelize) => ({
  type: Sequelize.INTEGER,
  allowNull: true,
  references: { model: 'master_dropdown_values', key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: 'SET NULL',
});
const timestamps = (Sequelize) => ({
  createdAt: { type: Sequelize.DATE, allowNull: false },
  updatedAt: { type: Sequelize.DATE, allowNull: false },
});
const PERIOD_UNITS = ['DAYS', 'WEEKS', 'MONTHS', 'YEARS'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('direct_quotations', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },

      quotationNo: { type: Sequelize.STRING(50), allowNull: false },
      revision: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      quotationCode: { type: Sequelize.STRING(60), allowNull: false, unique: true },
      previousQuotationId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'direct_quotations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },

      companyId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'companies', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      clientId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'clients', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },

      // client details as quoted
      clientName: { type: Sequelize.STRING(200), allowNull: false },
      clientLegalName: { type: Sequelize.STRING(200), allowNull: true },
      clientContactPerson: { type: Sequelize.STRING(100), allowNull: true },
      clientMobile: { type: Sequelize.STRING(20), allowNull: true },
      clientEmail: { type: Sequelize.STRING(150), allowNull: true },
      clientGstin: { type: Sequelize.STRING(15), allowNull: true },
      clientGstStatus: { type: Sequelize.STRING(50), allowNull: true },
      clientStateCode: { type: Sequelize.STRING(2), allowNull: true },
      clientBillingAddress: { type: Sequelize.TEXT, allowNull: true },
      siteAddress: { type: Sequelize.TEXT, allowNull: true },

      title: { type: Sequelize.STRING(255), allowNull: false },
      status: {
        type: Sequelize.ENUM('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'SUPERSEDED', 'EXPIRED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      quotationDate: { type: Sequelize.DATEONLY, allowNull: false },
      validUntil: { type: Sequelize.DATEONLY, allowNull: false },

      // GST: INTRA_STATE = CGST + SGST, INTER_STATE = IGST
      companyStateCode: { type: Sequelize.STRING(2), allowNull: true },
      taxType: { type: Sequelize.ENUM('INTRA_STATE', 'INTER_STATE'), allowNull: false, defaultValue: 'INTRA_STATE' },

      // amounts
      subTotal: money(Sequelize),
      cgstTotal: money(Sequelize),
      sgstTotal: money(Sequelize),
      igstTotal: money(Sequelize),
      gstTotal: money(Sequelize),
      grandTotal: money(Sequelize),

      // delivery, execution & warranty
      deliveryPeriodValue: { type: Sequelize.INTEGER, allowNull: true },
      deliveryPeriodUnit: { type: Sequelize.ENUM(...PERIOD_UNITS), allowNull: true },
      deliveryLocation: { type: Sequelize.STRING(500), allowNull: true },
      mobilisationDays: { type: Sequelize.INTEGER, allowNull: true },
      executionPeriodValue: { type: Sequelize.INTEGER, allowNull: true },
      executionPeriodUnit: { type: Sequelize.ENUM(...PERIOD_UNITS), allowNull: true },
      warrantyMonths: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      warrantyStartsFromId: masterFk(Sequelize), // WARRANTY_STARTS_FROM
      warrantyStartsFrom: { type: Sequelize.STRING(150), allowNull: true }, // copied name
      defectLiabilityMonths: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },

      // tracking
      sentAt: { type: Sequelize.DATE, allowNull: true },
      sentBy: userFk(Sequelize),
      acceptedAt: { type: Sequelize.DATE, allowNull: true },
      acceptedBy: userFk(Sequelize),
      rejectedAt: { type: Sequelize.DATE, allowNull: true },
      rejectedBy: userFk(Sequelize),
      rejectedReason: { type: Sequelize.STRING(500), allowNull: true },
      remarks: { type: Sequelize.TEXT, allowNull: true },
      createdBy: userFk(Sequelize),

      ...timestamps(Sequelize),
    });

    await queryInterface.addIndex('direct_quotations', ['quotationNo', 'revision'], {
      unique: true,
      name: 'uq_direct_quotations_no_revision',
    });
    await queryInterface.addIndex('direct_quotations', ['companyId', 'status'], {
      name: 'idx_direct_quotations_company_status',
    });
    await queryInterface.addIndex('direct_quotations', ['clientId'], { name: 'idx_direct_quotations_client' });
    await queryInterface.addIndex('direct_quotations', ['companyId', 'quotationDate'], {
      name: 'idx_direct_quotations_company_date',
    });

    await queryInterface.createTable('direct_quotation_items', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: quotationFk(Sequelize),
      // ITEM: from the Item Master (name, HSN, unit, GST % copied). OTHER_CHARGE: typed in.
      lineType: { type: Sequelize.ENUM('ITEM', 'OTHER_CHARGE'), allowNull: false, defaultValue: 'ITEM' },
      masterListId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'master_list', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      itemCode: { type: Sequelize.STRING(50), allowNull: true },
      name: { type: Sequelize.STRING(255), allowNull: false },
      brand: { type: Sequelize.STRING(150), allowNull: true },
      modelNumber: { type: Sequelize.STRING(150), allowNull: true },
      hsnCode: { type: Sequelize.STRING(20), allowNull: true },
      unit: { type: Sequelize.STRING(50), allowNull: true },
      quantity: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      unitPrice: money(Sequelize),
      gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      taxableAmount: money(Sequelize),
      cgstAmount: money(Sequelize),
      sgstAmount: money(Sequelize),
      igstAmount: money(Sequelize),
      gstAmount: money(Sequelize),
      totalPrice: money(Sequelize),
      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('direct_quotation_items', ['quotationId'], {
      name: 'idx_direct_quotation_items_quotation',
    });

    await queryInterface.createTable('direct_quotation_payment_terms', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: quotationFk(Sequelize),
      milestoneName: { type: Sequelize.STRING(255), allowNull: false },
      percent: { type: Sequelize.DECIMAL(5, 2), allowNull: false },
      amount: money(Sequelize),
      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('direct_quotation_payment_terms', ['quotationId'], {
      name: 'idx_direct_quotation_payment_terms_quotation',
    });

    await queryInterface.createTable('direct_quotation_scopes', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: quotationFk(Sequelize),
      scopeType: { type: Sequelize.ENUM('INCLUSION', 'EXCLUSION'), allowNull: false },
      masterDropdownId: masterFk(Sequelize),
      name: { type: Sequelize.STRING(255), allowNull: false },
      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('direct_quotation_scopes', ['quotationId'], {
      name: 'idx_direct_quotation_scopes_quotation',
    });

    await queryInterface.createTable('direct_quotation_terms', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: quotationFk(Sequelize),
      termNo: { type: Sequelize.INTEGER, allowNull: false },
      termText: { type: Sequelize.TEXT, allowNull: false },
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('direct_quotation_terms', ['quotationId'], {
      name: 'idx_direct_quotation_terms_quotation',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('direct_quotation_terms');
    await queryInterface.dropTable('direct_quotation_scopes');
    await queryInterface.dropTable('direct_quotation_payment_terms');
    await queryInterface.dropTable('direct_quotation_items');
    await queryInterface.dropTable('direct_quotations');
  },
};
