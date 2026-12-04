'use strict';

// Labour & installation charge per master list item, stored on its ITEM row of
// prospect_estimation_items. One charge per unit, no GST:
//   labourInstallationAmount = quantity x labourInstallationCharge
//   totalPrice               = taxableAmount + gstAmount + labourInstallationAmount
// prospect_estimations.labourTotal = sum of labourInstallationAmount
//   grandTotal = subTotal (material, before GST) + gstTotal + labourTotal

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const items = await queryInterface.describeTable('prospect_estimation_items');
    if (!items.labourInstallationCharge) {
      await queryInterface.addColumn('prospect_estimation_items', 'labourInstallationCharge', {
        ...money(Sequelize),
        after: 'gstAmount',
      });
    }
    if (!items.labourInstallationAmount) {
      await queryInterface.addColumn('prospect_estimation_items', 'labourInstallationAmount', {
        ...money(Sequelize),
        after: 'labourInstallationCharge',
      });
    }

    const estimations = await queryInterface.describeTable('prospect_estimations');
    if (!estimations.labourTotal) {
      await queryInterface.addColumn('prospect_estimations', 'labourTotal', {
        ...money(Sequelize),
        after: 'gstTotal',
      });
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('prospect_estimations', 'labourTotal');
    await queryInterface.removeColumn('prospect_estimation_items', 'labourInstallationAmount');
    await queryInterface.removeColumn('prospect_estimation_items', 'labourInstallationCharge');
  },
};
