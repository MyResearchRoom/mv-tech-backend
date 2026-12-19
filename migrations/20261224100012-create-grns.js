'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'grns',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          grn_number: { type: Sequelize.STRING(40), allowNull: false },
          po_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'purchase_orders', key: 'id' },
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
          posting_date: { type: Sequelize.DATEONLY, allowNull: false },
          supplier_challan_no: { type: Sequelize.STRING(80), allowNull: false },
          challan_date: { type: Sequelize.DATEONLY, allowNull: true },
          vehicle_no: { type: Sequelize.STRING(40), allowNull: true },
          received_by: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          accepted_warehouse_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'warehouses', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          rejected_warehouse_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'warehouses', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          status: {
            type: Sequelize.ENUM('DRAFT', 'SUBMITTED', 'CANCELLED'),
            allowNull: false,
            defaultValue: 'DRAFT',
          },
          remarks: { type: Sequelize.TEXT, allowNull: true },
          submitted_at: { type: Sequelize.DATE, allowNull: true },
          cancelled_at: { type: Sequelize.DATE, allowNull: true },
          cancel_reason: { type: Sequelize.STRING(500), allowNull: true },
          document: { type: Sequelize.BLOB('long'), allowNull: true },
          document_content_type: { type: Sequelize.STRING(100), allowNull: true },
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

      await ensureIndexes(queryInterface, 'grns', [
        { fields: ['company_id'], name: 'idx_grns_company' },
        { fields: ['company_id', 'grn_number'], unique: true, name: 'uq_grns_company_number' },
        {
          fields: ['company_id', 'supplier_id', 'supplier_challan_no'],
          name: 'idx_grns_company_supplier_challan',
        },
        { fields: ['po_id'], name: 'idx_grns_po' },
      ], { transaction });

      await queryInterface.createTable(
        'grn_items',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          grn_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'grns', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          po_item_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'purchase_order_items', key: 'id' },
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
          ordered_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          previously_received: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          received_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          accepted_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          rejected_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          reject_reason_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'master_dropdown_values', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          reject_remarks: { type: Sequelize.STRING(255), allowNull: true },
          rate: { type: Sequelize.DECIMAL(15, 4), allowNull: false },
          accepted_warehouse_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'warehouses', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          rejected_warehouse_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'warehouses', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          returned_from_accepted_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          returned_from_rejected_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          billed_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      await ensureIndexes(queryInterface, 'grn_items', [
        { fields: ['grn_id'], name: 'idx_grni_grn' },
        { fields: ['po_item_id'], name: 'idx_grni_po_item' },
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
      await queryInterface.dropTable('grn_items', { transaction });
      await queryInterface.dropTable('grns', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
