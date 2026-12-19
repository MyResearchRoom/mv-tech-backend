'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'purchase_orders',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          po_number: { type: Sequelize.STRING(40), allowNull: false },
          supplier_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'suppliers', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          pr_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'purchase_requisitions', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          project_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'projects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          order_date: { type: Sequelize.DATEONLY, allowNull: false },
          expected_date: { type: Sequelize.DATEONLY, allowNull: true },
          status: {
            type: Sequelize.ENUM(
              'DRAFT',
              'PENDING_APPROVAL',
              'APPROVED',
              'PARTIALLY_RECEIVED',
              'FULLY_RECEIVED',
              'CLOSED',
              'CANCELLED'
            ),
            allowNull: false,
            defaultValue: 'DRAFT',
          },
          payment_terms_days: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 30 },
          delivery_address: { type: Sequelize.TEXT, allowNull: true },
          terms_text: { type: Sequelize.TEXT, allowNull: true },
          quotation_document: { type: Sequelize.BLOB('long'), allowNull: true },
          quotation_document_content_type: { type: Sequelize.STRING(100), allowNull: true },
          is_intra_state: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          subtotal: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          discount_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          taxable_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          cgst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          sgst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          igst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          round_off: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          grand_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          approved_by: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          approved_at: { type: Sequelize.DATE, allowNull: true },
          rejection_reason: { type: Sequelize.STRING(500), allowNull: true },
          close_reason: { type: Sequelize.STRING(500), allowNull: true },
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

      await ensureIndexes(queryInterface, 'purchase_orders', [
        { fields: ['company_id'], name: 'idx_po_company' },
        { fields: ['company_id', 'po_number'], unique: true, name: 'uq_po_company_number' },
        { fields: ['company_id', 'status'], name: 'idx_po_company_status' },
        { fields: ['supplier_id'], name: 'idx_po_supplier' },
      ], { transaction });

      await queryInterface.createTable(
        'purchase_order_items',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          po_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'purchase_orders', key: 'id' },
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
          pr_item_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'purchase_requisition_items', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          description: { type: Sequelize.STRING(255), allowNull: false },
          hsn: { type: Sequelize.STRING(20), allowNull: true },
          unit: { type: Sequelize.STRING(50), allowNull: true },
          ordered_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          rate: { type: Sequelize.DECIMAL(15, 4), allowNull: false },
          discount_percent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
          gst_rate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
          taxable_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          cgst_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          sgst_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          igst_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          line_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          received_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          accepted_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          rejected_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          returned_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          closed_short_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          billed_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      await ensureIndexes(queryInterface, 'purchase_order_items', [
        { fields: ['po_id'], name: 'idx_poi_po' },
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
      await queryInterface.dropTable('purchase_order_items', { transaction });
      await queryInterface.dropTable('purchase_orders', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
