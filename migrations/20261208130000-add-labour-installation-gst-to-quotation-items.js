'use strict';

// GST on labour & installation for quotation lines (same as prospect_estimation_items):
//   labourInstallationGstAmount = labourInstallationAmount x labourInstallationGstPercent / 100
//   totalPrice = taxableAmount + gstAmount + labourInstallationAmount + labourInstallationGstAmount
// quotations.gstTotal includes the labour GST.
//
// Existing quotations keep their saved amounts (GST % 0): they were issued without labour GST.
// A quotation picks up the BOQ's labour GST % the next time its lines are rebuilt from the BOQ.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const items = await queryInterface.describeTable('quotation_items');
    if (!items.labourInstallationGstPercent) {
      await queryInterface.addColumn('quotation_items', 'labourInstallationGstPercent', {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
        after: 'labourInstallationAmount',
      });
    }
    if (!items.labourInstallationGstAmount) {
      await queryInterface.addColumn('quotation_items', 'labourInstallationGstAmount', {
        type: Sequelize.DECIMAL(14, 2),
        allowNull: false,
        defaultValue: 0,
        after: 'labourInstallationGstPercent',
      });
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('quotation_items', 'labourInstallationGstAmount');
    await queryInterface.removeColumn('quotation_items', 'labourInstallationGstPercent');
  },
};
