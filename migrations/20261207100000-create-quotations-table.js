'use strict';

// Quotation sent to the client for one tower, based on one APPROVED estimation version.
//   quotationNo    QT-2026-0012      same for every revision
//   revision       1, 2, 3 ...
//   quotationCode  QT-2026-0012-R2   unique
// DRAFT is edited in place. A SENT / REJECTED / EXPIRED quotation is changed by
// revising it: the next revision is created as DRAFT (previousQuotationId -> old one).

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
const userFk = (Sequelize) => ({
  type: Sequelize.INTEGER,
  allowNull: true,
  references: { model: 'users', key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: 'SET NULL',
});

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('quotations', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },

      quotationNo: { type: Sequelize.STRING(50), allowNull: false },
      revision: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      quotationCode: { type: Sequelize.STRING(60), allowNull: false, unique: true },
      previousQuotationId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'quotations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },

      prospectId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospects', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      prospectProjectId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_projects', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      towerId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_towers', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      // the APPROVED estimation (BOQ) version this quotation is based on
      estimationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_estimations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      companyId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'companies', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },

      title: { type: Sequelize.STRING(255), allowNull: false },
      status: {
        type: Sequelize.ENUM('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'SUPERSEDED', 'EXPIRED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      quotationDate: { type: Sequelize.DATEONLY, allowNull: false },
      validUntil: { type: Sequelize.DATEONLY, allowNull: false },

      // copied from the estimation when the quotation is created / revised
      estimationCode: { type: Sequelize.STRING(50), allowNull: false },
      estimationVersion: { type: Sequelize.INTEGER, allowNull: false },
      estimationTotal: money(Sequelize),

      // amounts
      subTotal: money(Sequelize),
      gstTotal: money(Sequelize),
      labourTotal: money(Sequelize),
      discountAmount: money(Sequelize),
      // quotation value: payment milestones are a % of this
      grandTotal: money(Sequelize),

      // delivery, execution & warranty
      deliveryPeriodValue: { type: Sequelize.INTEGER, allowNull: true },
      deliveryPeriodUnit: { type: Sequelize.ENUM('DAYS', 'WEEKS', 'MONTHS'), allowNull: true },
      deliveryLocation: { type: Sequelize.STRING(500), allowNull: true },
      mobilisationDays: { type: Sequelize.INTEGER, allowNull: true },
      executionPeriodValue: { type: Sequelize.INTEGER, allowNull: true },
      executionPeriodUnit: { type: Sequelize.ENUM('DAYS', 'WEEKS', 'MONTHS'), allowNull: true },
      warrantyMonths: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      warrantyStartsFrom: {
        type: Sequelize.ENUM('HANDOVER', 'TESTING_COMMISSIONING', 'SUPPLY'),
        allowNull: true,
      },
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

      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('quotations', ['quotationNo', 'revision'], {
      unique: true,
      name: 'uq_quotations_no_revision',
    });
    await queryInterface.addIndex('quotations', ['towerId', 'status'], { name: 'idx_quotations_tower_status' });
    await queryInterface.addIndex('quotations', ['prospectId'], { name: 'idx_quotations_prospect' });
    await queryInterface.addIndex('quotations', ['estimationId'], { name: 'idx_quotations_estimation' });
    await queryInterface.addIndex('quotations', ['companyId', 'status'], { name: 'idx_quotations_company_status' });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('quotations');
  },
};
