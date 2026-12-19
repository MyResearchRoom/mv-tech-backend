'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const suppliersTableExists = tables.some((table) => {
      const tableName = typeof table === 'string' ? table : table.tableName;
      return String(tableName).toLowerCase() === 'suppliers';
    });

    if (!suppliersTableExists) {
      await queryInterface.createTable('suppliers', {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        company_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'companies', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        supplier_code: { type: Sequelize.STRING(30), allowNull: false },
        name: { type: Sequelize.STRING(200), allowNull: false },
        contact_person: { type: Sequelize.STRING(150), allowNull: true },
        phone: { type: Sequelize.STRING(20), allowNull: true },
        email: { type: Sequelize.STRING(150), allowNull: true },
        gstin: { type: Sequelize.STRING(15), allowNull: true },
        state_code: { type: Sequelize.STRING(5), allowNull: true },
        pan: { type: Sequelize.STRING(10), allowNull: true },
        address_line1: { type: Sequelize.STRING(255), allowNull: true },
        address_line2: { type: Sequelize.STRING(255), allowNull: true },
        city: { type: Sequelize.STRING(100), allowNull: true },
        state: { type: Sequelize.STRING(100), allowNull: true },
        pincode: { type: Sequelize.STRING(10), allowNull: true },
        payment_terms_days: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 30 },
        status: { type: Sequelize.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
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
      }, { engine: 'InnoDB' });
    }

    const indexes = [
      { fields: ['company_id'], name: 'idx_suppliers_company' },
      { fields: ['company_id', 'supplier_code'], unique: true, name: 'uq_suppliers_company_code' },
      { fields: ['company_id', 'gstin'], unique: true, name: 'uq_suppliers_company_gstin' },
      { fields: ['company_id', 'status'], name: 'idx_suppliers_company_status' },
    ];

    await ensureIndexes(queryInterface, 'suppliers', indexes);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('suppliers');
  },
};
