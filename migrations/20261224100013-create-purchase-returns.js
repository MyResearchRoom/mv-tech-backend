'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'purchase_returns',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          return_number: { type: Sequelize.STRING(40), allowNull: false },
          grn_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'grns', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          supplier_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'suppliers', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          return_date: { type: Sequelize.DATEONLY, allowNull: false },
          warehouse_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'warehouses', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          reason: { type: Sequelize.STRING(500), allowNull: false },
          transporter_vehicle: { type: Sequelize.STRING(100), allowNull: true },
          status: { type: Sequelize.ENUM('DRAFT', 'SUBMITTED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' },
          debit_note_id: { type: Sequelize.INTEGER, allowNull: true },
          submitted_at: { type: Sequelize.DATE, allowNull: true },
          cancelled_at: { type: Sequelize.DATE, allowNull: true },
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
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      await ensureIndexes(queryInterface, 'purchase_returns', [
        { fields: ['company_id'], name: 'idx_prt_company' },
        { fields: ['company_id', 'return_number'], unique: true, name: 'uq_prt_company_number' },
        { fields: ['grn_id'], name: 'idx_prt_grn' },
      ], { transaction });

      await queryInterface.createTable(
        'purchase_return_items',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          return_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'purchase_returns', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          grn_item_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'grn_items', key: 'id' },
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
          qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          rate: { type: Sequelize.DECIMAL(15, 4), allowNull: false },
          source_bucket: { type: Sequelize.ENUM('ACCEPTED', 'REJECTED'), allowNull: false },
          replacement_expected: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      await ensureIndexes(queryInterface, 'purchase_return_items', [
        { fields: ['return_id'], name: 'idx_prti_return' },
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
      await queryInterface.dropTable('purchase_return_items', { transaction });
      await queryInterface.dropTable('purchase_returns', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
