'use strict';

const REJECTION_REASONS = [
  'Damaged in transit',
  'Defective / not working',
  'Wrong item delivered',
  'Specification mismatch',
  'Expired / aged stock',
  'Other',
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const existing = await queryInterface.sequelize.query(
      "SELECT name FROM master_dropdown_values WHERE typeCode = 'REJECTION_REASON'",
      { type: Sequelize.QueryTypes.SELECT }
    );
    const existingNames = new Set(existing.map((row) => row.name.toLowerCase()));

    const now = new Date();
    const rows = REJECTION_REASONS
      .filter((name) => !existingNames.has(name.toLowerCase()))
      .map((name) => ({
        typeCode: 'REJECTION_REASON',
        name,
        description: null,
        isSystem: false,
        createdBy: 0,
        createdAt: now,
        updatedAt: now,
      }));

    if (rows.length) {
      await queryInterface.bulkInsert('master_dropdown_values', rows);
    }
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.bulkDelete('master_dropdown_values', {
      typeCode: 'REJECTION_REASON',
      name: { [Sequelize.Op.in]: REJECTION_REASONS },
    });
  },
};
