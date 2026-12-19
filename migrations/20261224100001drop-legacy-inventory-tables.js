'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const rawTables = await queryInterface.showAllTables({ transaction });
      const existingTables = new Set(
        rawTables.map((t) => (typeof t === 'string' ? t : Object.values(t)[0]).toLowerCase())
      );

      // Drop child tables first, then parent inventory_items
      if (existingTables.has('inventory_item_photos')) {
        await queryInterface.dropTable('inventory_item_photos', { transaction });
      }
      if (existingTables.has('inventry_stock_entries')) {
        await queryInterface.dropTable('inventry_stock_entries', { transaction });
      }
      if (existingTables.has('inventory_items')) {
        await queryInterface.dropTable('inventory_items', { transaction });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const rawTables = await queryInterface.showAllTables({ transaction });
      const existingTables = new Set(
        rawTables.map((t) => (typeof t === 'string' ? t : Object.values(t)[0]).toLowerCase())
      );

      if (!existingTables.has('inventory_items')) {
        await queryInterface.createTable(
          'inventory_items',
          {
            id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            itemCode: { type: Sequelize.STRING(50), allowNull: false, unique: true },
            name: { type: Sequelize.STRING(255), allowNull: false },
            modelNumber: { type: Sequelize.STRING(100), allowNull: true },
            company: { type: Sequelize.STRING(150), allowNull: true },
            itemCompanyId: {
              type: Sequelize.INTEGER,
              allowNull: true,
              references: { model: 'master_dropdown_values', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'SET NULL',
            },
            hsnCode: { type: Sequelize.STRING(20), allowNull: true },
            category: { type: Sequelize.STRING(150), allowNull: true },
            categoryId: {
              type: Sequelize.INTEGER,
              allowNull: true,
              references: { model: 'master_dropdown_values', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'SET NULL',
            },
            itemGroup: { type: Sequelize.STRING(100), allowNull: true },
            itemGroupId: {
              type: Sequelize.INTEGER,
              allowNull: true,
              references: { model: 'master_dropdown_values', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'SET NULL',
            },
            itemType: { type: Sequelize.STRING(100), allowNull: true },
            itemTypeId: {
              type: Sequelize.INTEGER,
              allowNull: true,
              references: { model: 'master_dropdown_values', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'SET NULL',
            },
            barcode: { type: Sequelize.STRING(100), allowNull: true },
            rackBox: { type: Sequelize.STRING(100), allowNull: true },
            unit: { type: Sequelize.STRING(50), allowNull: false },
            unitId: {
              type: Sequelize.INTEGER,
              allowNull: true,
              references: { model: 'master_dropdown_values', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'SET NULL',
            },
            price: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            reorderLevel: { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
            currentStock: { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
            active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
            createdBy: {
              type: Sequelize.INTEGER,
              allowNull: true,
              references: { model: 'users', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'SET NULL',
            },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
          },
          { transaction }
        );

        await queryInterface.addIndex('inventory_items', ['name'], { transaction });
        await queryInterface.addIndex('inventory_items', ['barcode'], { transaction });
        await queryInterface.addIndex('inventory_items', ['hsnCode'], { transaction });
        await queryInterface.addIndex('inventory_items', ['category'], { transaction });
        await queryInterface.addIndex('inventory_items', ['company'], { transaction });
        await queryInterface.addIndex('inventory_items', ['active'], { transaction });
      }

      if (!existingTables.has('inventry_stock_entries')) {
        await queryInterface.createTable(
          'inventry_stock_entries',
          {
            id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            entryNo: { type: Sequelize.STRING(20), allowNull: false, unique: true },
            itemId: {
              type: Sequelize.INTEGER,
              allowNull: false,
              references: { model: 'inventory_items', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'RESTRICT',
            },
            entryDate: { type: Sequelize.DATEONLY, allowNull: false },
            quantity: { type: Sequelize.DECIMAL(14, 3), allowNull: false },
            rate: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
            amount: { type: Sequelize.DECIMAL(16, 2), allowNull: false, defaultValue: 0 },
            supplierName: { type: Sequelize.STRING(200), allowNull: true },
            remarks: { type: Sequelize.TEXT, allowNull: true },
            document: { type: Sequelize.BLOB('long'), allowNull: true },
            documentContentType: { type: Sequelize.STRING(100), allowNull: true },
            createdBy: {
              type: Sequelize.INTEGER,
              allowNull: true,
              references: { model: 'users', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'SET NULL',
            },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
          },
          { transaction }
        );

        await queryInterface.addIndex('inventry_stock_entries', ['entryDate'], { transaction });
        await queryInterface.addIndex('inventry_stock_entries', ['itemId'], { transaction });
        await queryInterface.addIndex('inventry_stock_entries', ['supplierName'], { transaction });
      }

      if (!existingTables.has('inventory_item_photos')) {
        await queryInterface.createTable(
          'inventory_item_photos',
          {
            id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
            itemId: {
              type: Sequelize.INTEGER,
              allowNull: false,
              references: { model: 'inventory_items', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'CASCADE',
            },
            photo: { type: Sequelize.BLOB('long'), allowNull: false },
            photoContentType: { type: Sequelize.STRING(100), allowNull: false },
            addedBy: {
              type: Sequelize.INTEGER,
              allowNull: true,
              references: { model: 'users', key: 'id' },
              onUpdate: 'CASCADE',
              onDelete: 'SET NULL',
            },
            createdAt: { type: Sequelize.DATE, allowNull: false },
            updatedAt: { type: Sequelize.DATE, allowNull: false },
          },
          { transaction }
        );

        await queryInterface.addIndex('inventory_item_photos', ['itemId'], { transaction });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
