'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('master_list');

    if (!table.labourAndInstallationCharges) {
      await queryInterface.addColumn('master_list', 'labourAndInstallationCharges', {
        type: Sequelize.DECIMAL(14, 2),
        allowNull: false,
        defaultValue: 0,
        after: 'gstRate',
      });
    }

    if (!table.gstForLabourAndInstallationCharges) {
      await queryInterface.addColumn('master_list', 'gstForLabourAndInstallationCharges', {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0,
        after: 'labourAndInstallationCharges',
      });
    }
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable('master_list');
    if (table.gstForLabourAndInstallationCharges) {
      await queryInterface.removeColumn('master_list', 'gstForLabourAndInstallationCharges');
    }
    if (table.labourAndInstallationCharges) {
      await queryInterface.removeColumn('master_list', 'labourAndInstallationCharges');
    }
  },
};
