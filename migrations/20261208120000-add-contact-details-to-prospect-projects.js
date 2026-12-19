'use strict';

// prospect_projects (legal entity): email, mobile and website of the entity.
// Column names match clients.email / clients.mobile / clients.website, so they can be
// copied as they are when the legal entity is converted to a client.

const COLUMNS = (Sequelize) => ({
  email: { type: Sequelize.STRING(150), allowNull: true, defaultValue: null },
  mobile: { type: Sequelize.STRING(20), allowNull: true, defaultValue: null },
  website: { type: Sequelize.STRING(200), allowNull: true, defaultValue: null },
});

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('prospect_projects');
    for (const [name, definition] of Object.entries(COLUMNS(Sequelize))) {
      if (!table[name]) {
        await queryInterface.addColumn('prospect_projects', name, definition);
      }
    }
  },

  async down(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('prospect_projects');
    for (const name of Object.keys(COLUMNS(Sequelize))) {
      if (table[name]) {
        await queryInterface.removeColumn('prospect_projects', name);
      }
    }
  },
};
