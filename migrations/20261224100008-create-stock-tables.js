'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'stock_ledger_entries',
        {
          id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          item_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'master_list', key: 'id' },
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
          posting_date: { type: Sequelize.DATEONLY, allowNull: false },
          posted_at: { type: Sequelize.DATE, allowNull: false },
          qty_change: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          balance_qty_after: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          incoming_rate: { type: Sequelize.DECIMAL(15, 4), allowNull: false, defaultValue: 0 },
          valuation_rate: { type: Sequelize.DECIMAL(15, 4), allowNull: false, defaultValue: 0 },
          stock_value_change: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          voucher_type: {
            type: Sequelize.ENUM('GRN', 'PURCHASE_RETURN', 'MATERIAL_ISSUE', 'OPENING', 'ADJUSTMENT'),
            allowNull: false,
          },
          voucher_id: { type: Sequelize.INTEGER, allowNull: false },
          voucher_item_id: { type: Sequelize.INTEGER, allowNull: true },
          voucher_no: { type: Sequelize.STRING(40), allowNull: true },
          is_cancellation: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          project_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'projects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          remarks: { type: Sequelize.TEXT, allowNull: true },
          created_by: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          created_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      await ensureIndexes(queryInterface, 'stock_ledger_entries', [
        { fields: ['company_id'], name: 'idx_sle_company' },
        {
          fields: ['company_id', 'item_id', 'warehouse_id', 'posted_at'],
          name: 'idx_sle_company_item_wh_posted',
        },
        { fields: ['voucher_type', 'voucher_id'], name: 'idx_sle_voucher' },
      ], { transaction });

      await queryInterface.createTable(
        'stock_balances',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          item_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'master_list', key: 'id' },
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
          qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          avg_rate: { type: Sequelize.DECIMAL(15, 4), allowNull: false, defaultValue: 0 },
          stock_value: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      await ensureIndexes(queryInterface, 'stock_balances', [
        { fields: ['company_id'], name: 'idx_sb_company' },
        {
          fields: ['company_id', 'item_id', 'warehouse_id'],
          unique: true,
          name: 'uq_sb_company_item_wh',
        },
      ], { transaction });

      await queryInterface.createTable(
        'stock_reservations',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          item_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'master_list', key: 'id' },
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
          project_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'projects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          source_grn_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
          },
          qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          fulfilled_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          status: {
            type: Sequelize.ENUM('ACTIVE', 'RELEASED', 'FULFILLED'),
            allowNull: false,
            defaultValue: 'ACTIVE',
          },
          remarks: { type: Sequelize.TEXT, allowNull: true },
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
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      const reservationColumns = await queryInterface.describeTable('stock_reservations', { transaction });
      if (!reservationColumns.source_grn_id) {
        await queryInterface.addColumn(
          'stock_reservations',
          'source_grn_id',
          { type: Sequelize.INTEGER, allowNull: true },
          { transaction }
        );
      }

      await ensureIndexes(queryInterface, 'stock_reservations', [
        { fields: ['company_id'], name: 'idx_sr_company' },
        { fields: ['company_id', 'item_id', 'warehouse_id', 'status'], name: 'idx_sr_lookup' },
        { fields: ['project_id'], name: 'idx_sr_project' },
        { fields: ['source_grn_id'], name: 'idx_sr_source_grn' },
      ], { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.dropTable('stock_reservations', { transaction });
      await queryInterface.dropTable('stock_balances', { transaction });
      await queryInterface.dropTable('stock_ledger_entries', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
