'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const tables = await queryInterface.showAllTables({ transaction });
      const warehousesTableExists = tables.some((table) => {
        const tableName = typeof table === 'string' ? table : table.tableName;
        return String(tableName).toLowerCase() === 'warehouses';
      });

      if (!warehousesTableExists) {
        await queryInterface.createTable('warehouses', {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          company_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT',
          },
          name: { type: Sequelize.STRING(150), allowNull: false },
          code: { type: Sequelize.STRING(30), allowNull: false },
          type: { type: Sequelize.ENUM('MAIN', 'REJECTED', 'SITE'), allowNull: false, defaultValue: 'MAIN' },
          project_id: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'projects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          address: { type: Sequelize.TEXT, allowNull: true },
          is_default: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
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
        }, { engine: 'InnoDB', transaction });
      }

      const indexes = [
        { fields: ['company_id'], name: 'idx_warehouses_company' },
        { fields: ['company_id', 'code'], unique: true, name: 'uq_warehouses_company_code' },
        { fields: ['company_id', 'type'], name: 'idx_warehouses_company_type' },
      ];
      await ensureIndexes(queryInterface, 'warehouses', indexes, { transaction });

      const companies = await queryInterface.sequelize.query('SELECT id FROM companies', {
        type: Sequelize.QueryTypes.SELECT,
        transaction,
      });

      if (companies.length > 0) {
        const existingSeedWarehouses = await queryInterface.sequelize.query(
          "SELECT company_id, code FROM warehouses WHERE code IN ('MAIN', 'REJECTED')",
          { type: Sequelize.QueryTypes.SELECT, transaction }
        );
        const existingWarehouseKeys = new Set(
          existingSeedWarehouses.map((warehouse) => `${warehouse.company_id}:${warehouse.code}`)
        );
        const now = new Date();
        const seedRows = [];
        for (const c of companies) {
          const mainKey = `${c.id}:MAIN`;
          if (!existingWarehouseKeys.has(mainKey)) {
            seedRows.push({
              company_id: c.id,
              name: 'Main Store',
              code: 'MAIN',
              type: 'MAIN',
              project_id: null,
              address: null,
              is_default: true,
              status: 'ACTIVE',
              created_by: null,
              updated_by: null,
              created_at: now,
              updated_at: now,
            });
          }
          const rejectedKey = `${c.id}:REJECTED`;
          if (!existingWarehouseKeys.has(rejectedKey)) {
            seedRows.push({
              company_id: c.id,
              name: 'Rejected / Quarantine',
              code: 'REJECTED',
              type: 'REJECTED',
              project_id: null,
              address: null,
              is_default: true,
              status: 'ACTIVE',
              created_by: null,
              updated_by: null,
              created_at: now,
              updated_at: now,
            });
          }
        }
        if (seedRows.length > 0) {
          await queryInterface.bulkInsert('warehouses', seedRows, { transaction });
        }
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('warehouses');
  },
};
