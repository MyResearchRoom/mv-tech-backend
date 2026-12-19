'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'purchase_invoices',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          invoice_number: { type: Sequelize.STRING(40), allowNull: false },
          supplier_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'suppliers', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          po_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'purchase_orders', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          supplier_invoice_no: { type: Sequelize.STRING(80), allowNull: false },
          supplier_invoice_date: { type: Sequelize.DATEONLY, allowNull: false },
          due_date: { type: Sequelize.DATEONLY, allowNull: true },
          status: {
            type: Sequelize.ENUM('DRAFT', 'ON_HOLD', 'APPROVED', 'CANCELLED'),
            allowNull: false,
            defaultValue: 'DRAFT',
          },
          match_status: {
            type: Sequelize.ENUM('MATCHED', 'MISMATCH', 'NOT_CHECKED'),
            allowNull: false,
            defaultValue: 'NOT_CHECKED',
          },
          match_notes: { type: Sequelize.JSON, allowNull: true },
          override_by: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          override_reason: { type: Sequelize.STRING(500), allowNull: true },
          is_intra_state: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          subtotal: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          discount_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          taxable_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          cgst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          sgst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          igst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          round_off: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          grand_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          payment_status: {
            type: Sequelize.ENUM('UNPAID', 'PARTIALLY_PAID', 'PAID'),
            allowNull: false,
            defaultValue: 'UNPAID',
          },
          paid_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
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

      await ensureIndexes(queryInterface, 'purchase_invoices', [
        { fields: ['company_id'], name: 'idx_pinv_company' },
        { fields: ['company_id', 'invoice_number'], unique: true, name: 'uq_pinv_company_number' },
        {
          fields: ['company_id', 'supplier_id', 'supplier_invoice_no'],
          unique: true,
          name: 'uq_pinv_supplier_inv_no',
        },
        { fields: ['po_id'], name: 'idx_pinv_po' },
      ], { transaction });

      await queryInterface.createTable(
        'purchase_invoice_items',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          invoice_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'purchase_invoices', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          grn_item_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'grn_items', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          po_item_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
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
          billed_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          rate: { type: Sequelize.DECIMAL(15, 4), allowNull: false },
          gst_rate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
          taxable_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          cgst_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          sgst_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          igst_amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          line_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      await ensureIndexes(queryInterface, 'purchase_invoice_items', [
        { fields: ['invoice_id'], name: 'idx_pinvi_inv' },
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
      await queryInterface.dropTable('purchase_invoice_items', { transaction });
      await queryInterface.dropTable('purchase_invoices', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
