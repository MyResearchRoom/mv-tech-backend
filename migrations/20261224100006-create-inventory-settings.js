'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'inventory_settings',
      {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        company_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          unique: true,
          references: { model: 'companies', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        over_receipt_percent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
        qty_tolerance_percent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
        price_tolerance_percent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
        allow_negative_stock: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        auto_reserve_project_stock: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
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
      { engine: 'InnoDB' }
    );

    await ensureIndexes(queryInterface, 'inventory_settings', [
      { fields: ['company_id'], unique: true, name: 'uq_inventory_settings_company' },
    ]);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('inventory_settings');
  },
};
