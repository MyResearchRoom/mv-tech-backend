'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        'material_issues',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          issue_number: { type: Sequelize.STRING(40), allowNull: false },
          challan_no: { type: Sequelize.STRING(60), allowNull: true },
          challan_date: { type: Sequelize.DATEONLY, allowNull: true },
          project_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'projects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          warehouse_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'warehouses', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          issue_date: { type: Sequelize.DATEONLY, allowNull: false },
          issued_to: { type: Sequelize.STRING(150), allowNull: true },
          remarks: { type: Sequelize.TEXT, allowNull: true },
          status: {
            type: Sequelize.ENUM('DRAFT', 'SUBMITTED', 'CANCELLED'),
            allowNull: false,
            defaultValue: 'DRAFT',
          },
          cancel_reason: { type: Sequelize.STRING(500), allowNull: true },
          created_by: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          updated_by: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
          updated_at: {
            type: Sequelize.DATE,
            allowNull: false,
            defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'),
          },
        },
        { transaction, engine: 'InnoDB' }
      );

      const materialIssueColumns = await queryInterface.describeTable('material_issues', { transaction });
      if (!materialIssueColumns.challan_no) {
        await queryInterface.addColumn(
          'material_issues',
          'challan_no',
          { type: Sequelize.STRING(60), allowNull: true },
          { transaction }
        );
      }

      await ensureIndexes(queryInterface, 'material_issues', [
        { fields: ['company_id', 'issue_number'], unique: true, name: 'uq_material_issues_company_no' },
        { fields: ['company_id', 'status'], name: 'idx_material_issues_company_status' },
        { fields: ['company_id', 'challan_no'], name: 'idx_material_issues_company_challan' },
        { fields: ['project_id'], name: 'idx_material_issues_project' },
      ], { transaction });

      await queryInterface.createTable(
        'material_issue_items',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          material_issue_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'material_issues', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          item_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'master_list', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          reservation_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'stock_reservations', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          rate: { type: Sequelize.DECIMAL(15, 4), allowNull: false, defaultValue: 0 },
          total_value: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
        },
        { transaction, engine: 'InnoDB' }
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('material_issue_items', { transaction });
      await queryInterface.dropTable('material_issues', { transaction });
    });
  },
};
