'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('purchase_requisition_items');
    if (!columns.sales_order_item_id) {
      await queryInterface.addColumn(
        'purchase_requisition_items',
        'sales_order_item_id',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'sales_order_items', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        }
      );
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('purchase_requisition_items');
    if (columns.sales_order_item_id) {
      await queryInterface.removeColumn('purchase_requisition_items', 'sales_order_item_id');
    }
  },
};
