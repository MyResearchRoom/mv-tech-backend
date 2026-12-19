'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'debit_notes',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          dn_number: { type: Sequelize.STRING(40), allowNull: false },
          purchase_invoice_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'purchase_invoices', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          purchase_return_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'purchase_returns', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          supplier_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'suppliers', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          date: { type: Sequelize.DATEONLY, allowNull: false },
          reason: { type: Sequelize.STRING(500), allowNull: false },
          is_intra_state: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          taxable_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          cgst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          sgst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          igst_total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          round_off: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          total: { type: Sequelize.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
          status: { type: Sequelize.ENUM('DRAFT', 'SUBMITTED', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' },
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

      await ensureIndexes(queryInterface, 'debit_notes', [
        { fields: ['company_id'], name: 'idx_dn_company' },
        { fields: ['company_id', 'dn_number'], unique: true, name: 'uq_dn_company_number' },
        { fields: ['purchase_invoice_id'], name: 'idx_dn_invoice' },
      ], { transaction });

      await queryInterface.createTable(
        'debit_note_items',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          debit_note_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'debit_notes', key: 'id' },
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
          qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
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

      await ensureIndexes(queryInterface, 'debit_note_items', [
        { fields: ['debit_note_id'], name: 'idx_dni_dn' },
      ], { transaction });

      const debitNoteConstraint = await queryInterface.showConstraint(
        'purchase_returns',
        'fk_prt_debit_note',
        { transaction }
      );
      const existingDebitNoteConstraint = debitNoteConstraint.find(
        (constraint) => constraint.constraintName === 'fk_prt_debit_note'
      );
      if (existingDebitNoteConstraint) {
        if (existingDebitNoteConstraint.constraintType !== 'FOREIGN KEY') {
          throw new Error('Existing constraint "fk_prt_debit_note" is not a foreign key.');
        }
      } else {
        await queryInterface.addConstraint('purchase_returns', {
          fields: ['debit_note_id'],
          type: 'foreign key',
          name: 'fk_prt_debit_note',
          references: { table: 'debit_notes', field: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
          transaction,
        });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.removeConstraint('purchase_returns', 'fk_prt_debit_note', { transaction });
      await queryInterface.dropTable('debit_note_items', { transaction });
      await queryInterface.dropTable('debit_notes', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
