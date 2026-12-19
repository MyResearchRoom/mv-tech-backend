'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const tableDesc = await queryInterface.describeTable('master_list', { transaction });

      if (!tableDesc.is_stock_item) {
        await queryInterface.addColumn(
          'master_list',
          'is_stock_item',
          { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true, after: 'modelNumber' },
          { transaction }
        );
      }
      if (!tableDesc.reorder_level) {
        await queryInterface.addColumn(
          'master_list',
          'reorder_level',
          { type: Sequelize.DECIMAL(15, 3), allowNull: false, defaultValue: 0, after: 'is_stock_item' },
          { transaction }
        );
      }
      if (!tableDesc.reorder_qty) {
        await queryInterface.addColumn(
          'master_list',
          'reorder_qty',
          { type: Sequelize.DECIMAL(15, 3), allowNull: true, after: 'reorder_level' },
          { transaction }
        );
      }
      if (!tableDesc.default_purchase_rate) {
        await queryInterface.addColumn(
          'master_list',
          'default_purchase_rate',
          { type: Sequelize.DECIMAL(15, 4), allowNull: true, after: 'reorder_qty' },
          { transaction }
        );
      }
      if (!tableDesc.valuation_method) {
        await queryInterface.addColumn(
          'master_list',
          'valuation_method',
          { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'WEIGHTED_AVG', after: 'default_purchase_rate' },
          { transaction }
        );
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
      const tableDesc = await queryInterface.describeTable('master_list', { transaction });
      for (const col of ['valuation_method', 'default_purchase_rate', 'reorder_qty', 'reorder_level', 'is_stock_item']) {
        if (tableDesc[col]) {
          await queryInterface.removeColumn('master_list', col, { transaction });
        }
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
