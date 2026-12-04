'use strict';

// Default ROOM_TYPE values in master_dropdown_values.
// Inserted by name (ids are given by the database), and skipped if they already exist.
const ROOM_TYPES = ['Bedroom', 'Hall', 'Kitchen', 'Study', 'Bathroom', 'Balcony', 'Pooja'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const existing = await queryInterface.sequelize.query(
      "SELECT name FROM master_dropdown_values WHERE typeCode = 'ROOM_TYPE'",
      { type: Sequelize.QueryTypes.SELECT }
    );
    const existingNames = new Set(existing.map((row) => row.name.toLowerCase()));

    const now = new Date();
    const rows = ROOM_TYPES
      .filter((name) => !existingNames.has(name.toLowerCase()))
      .map((name) => ({
        typeCode: 'ROOM_TYPE',
        name,
        description: null,
        createdBy: 0,
        createdAt: now,
        updatedAt: now,
      }));

    if (rows.length) await queryInterface.bulkInsert('master_dropdown_values', rows);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.bulkDelete('master_dropdown_values', {
      typeCode: 'ROOM_TYPE',
      name: { [Sequelize.Op.in]: ROOM_TYPES },
    });
  },
};
