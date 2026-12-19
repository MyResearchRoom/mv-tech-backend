'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('activity_log', 'entityType', {
      type: Sequelize.STRING(50),
      allowNull: false,
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn('activity_log', 'entityType', {
      type: Sequelize.ENUM('prospect', 'client', 'project'),
      allowNull: false,
    });
  },
};
