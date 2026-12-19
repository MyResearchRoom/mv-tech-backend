'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.createTable(
        'purchase_requisitions',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          pr_number: { type: Sequelize.STRING(40), allowNull: false },
          project_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'projects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          requested_by: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          required_by_date: { type: Sequelize.DATEONLY, allowNull: true },
          status: {
            type: Sequelize.ENUM('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ORDERED', 'CANCELLED'),
            allowNull: false,
            defaultValue: 'DRAFT',
          },
          remarks: { type: Sequelize.TEXT, allowNull: true },
          approved_by: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          approved_at: { type: Sequelize.DATE, allowNull: true },
          rejection_reason: { type: Sequelize.STRING(500), allowNull: true },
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

      await ensureIndexes(queryInterface, 'purchase_requisitions', [
        { fields: ['company_id'], name: 'idx_pr_company' },
        { fields: ['company_id', 'pr_number'], unique: true, name: 'uq_pr_company_number' },
        { fields: ['company_id', 'status'], name: 'idx_pr_company_status' },
      ], { transaction });

      await queryInterface.createTable(
        'purchase_requisition_items',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          pr_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'purchase_requisitions', key: 'id' },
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
          sales_order_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'sales_orders', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          sales_order_item_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'sales_order_items', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false },
          unit: { type: Sequelize.STRING(50), allowNull: true },
          notes: { type: Sequelize.STRING(255), allowNull: true },
          ordered_qty: { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0 },
          created_at: { type: Sequelize.DATE, allowNull: false },
          updated_at: { type: Sequelize.DATE, allowNull: false },
        },
        { engine: 'InnoDB', transaction }
      );

      await ensureIndexes(queryInterface, 'purchase_requisition_items', [
        { fields: ['pr_id'], name: 'idx_pri_pr' },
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
      await queryInterface.dropTable('purchase_requisition_items', { transaction });
      await queryInterface.dropTable('purchase_requisitions', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
