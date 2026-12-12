'use strict';

// GST on labour & installation, per ITEM row of prospect_estimation_items:
//   labourInstallationGstPercent = GST % on the labour charge (default from master_list.gstForLabourAndInstallationCharges)
//   labourInstallationGstAmount  = labourInstallationAmount x labourInstallationGstPercent / 100
//   totalPrice = taxableAmount + gstAmount + labourInstallationAmount + labourInstallationGstAmount
// prospect_estimations.gstTotal now includes the labour GST.
//
// Existing rows: the GST % (and the labour charge, where it is still 0) is filled from the
// item master, then row and header amounts are recalculated.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const items = await queryInterface.describeTable('prospect_estimation_items');
    if (!items.labourInstallationGstPercent) {
      await queryInterface.addColumn('prospect_estimation_items', 'labourInstallationGstPercent', {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
        after: 'labourInstallationAmount',
      });
    }
    if (!items.labourInstallationGstAmount) {
      await queryInterface.addColumn('prospect_estimation_items', 'labourInstallationGstAmount', {
        type: Sequelize.DECIMAL(14, 2),
        allowNull: false,
        defaultValue: 0,
        after: 'labourInstallationGstPercent',
      });
    }

    // Defaults from the item master (only for estimations still open to changes).
    await queryInterface.sequelize.query(`
      UPDATE prospect_estimation_items i
      JOIN prospect_estimations e ON e.id = i.estimationId
      JOIN master_list m ON m.id = i.masterListId
      SET i.labourInstallationGstPercent = COALESCE(m.gstForLabourAndInstallationCharges, 0),
          i.labourInstallationCharge = IF(i.labourInstallationCharge = 0,
                                          COALESCE(m.labourAndInstallationCharges, 0),
                                          i.labourInstallationCharge)
      WHERE i.lineType = 'ITEM' AND e.status IN ('DRAFT', 'SENT', 'REJECTED')
    `);

    // Row amounts.
    await queryInterface.sequelize.query(`
      UPDATE prospect_estimation_items
      SET labourInstallationAmount = ROUND(quantity * labourInstallationCharge, 2),
          labourInstallationGstAmount = ROUND(ROUND(quantity * labourInstallationCharge, 2) * labourInstallationGstPercent / 100, 2),
          totalPrice = taxableAmount + gstAmount
                     + ROUND(quantity * labourInstallationCharge, 2)
                     + ROUND(ROUND(quantity * labourInstallationCharge, 2) * labourInstallationGstPercent / 100, 2)
    `);

    // Header totals.
    await queryInterface.sequelize.query(`
      UPDATE prospect_estimations e
      JOIN (
        SELECT estimationId,
               SUM(taxableAmount) AS subTotal,
               SUM(gstAmount + labourInstallationGstAmount) AS gstTotal,
               SUM(labourInstallationAmount) AS labourTotal,
               SUM(totalPrice) AS grandTotal
        FROM prospect_estimation_items
        GROUP BY estimationId
      ) t ON t.estimationId = e.id
      SET e.subTotal = t.subTotal, e.gstTotal = t.gstTotal, e.labourTotal = t.labourTotal, e.grandTotal = t.grandTotal
    `);
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('prospect_estimation_items', 'labourInstallationGstAmount');
    await queryInterface.removeColumn('prospect_estimation_items', 'labourInstallationGstPercent');
  },
};
