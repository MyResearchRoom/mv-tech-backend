'use strict';

// Sales order = material only (PO and SO are now entered together on one screen).
//   - A sales order line is the material (ITEM) or an additional charge (OTHER_CHARGE). Its bill
//     total is material + GST on material only.
//   - Labour & installation is no longer its own INSTALLATION line: it is kept on the ITEM line for
//     reference (labourRate, labourGstRate, labourAmount, labourGstAmount) and summed on the
//     sales order (labourSubTotal, labourGstTotal). The work order reads it from there.
//   - Older sales orders keep their INSTALLATION lines (still read by the screens and work orders).

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

const addMissing = async (queryInterface, table, columns) => {
  const existing = await queryInterface.describeTable(table);
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing[name]) await queryInterface.addColumn(table, name, definition);
  }
};

const removePresent = async (queryInterface, table, names) => {
  const existing = await queryInterface.describeTable(table);
  for (const name of names) {
    if (existing[name]) await queryInterface.removeColumn(table, name);
  }
};

const ITEM_COLUMNS = ['labourRate', 'labourGstRate', 'labourAmount', 'labourGstAmount'];
const ORDER_COLUMNS = ['labourSubTotal', 'labourGstTotal'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await addMissing(queryInterface, 'sales_order_items', {
      labourRate: money(Sequelize),
      labourGstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      labourAmount: money(Sequelize),
      labourGstAmount: money(Sequelize),
    });
    await addMissing(queryInterface, 'sales_orders', {
      labourSubTotal: money(Sequelize),
      labourGstTotal: money(Sequelize),
    });
  },

  async down(queryInterface) {
    await removePresent(queryInterface, 'sales_order_items', ITEM_COLUMNS);
    await removePresent(queryInterface, 'sales_orders', ORDER_COLUMNS);
  },
};
