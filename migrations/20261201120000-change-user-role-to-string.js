'use strict';

const PREVIOUS_ROLES = [
  "ADMIN",
  "DESIGN HEAD",
  "INVENTORY MANAGER",
  "PROJECT MANAGER",
  "ACCOUNT MANAGER",
  "CLIENT MANAGER",
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn("users", "role", {
      type: Sequelize.STRING,
      allowNull: true,
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn("users", "role", {
      type: Sequelize.ENUM(...PREVIOUS_ROLES),
      allowNull: true,
    });
  },
};
