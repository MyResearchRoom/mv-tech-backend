'use strict';

// Bill type of a sales order comes from master_dropdown_values (typeCode BILL_TYPE).
// Seeds the two default options; more can be added from the master dropdown screen.

const TYPE_CODE = 'BILL_TYPE';
const NAMES = ['Credit', 'Debit'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const existing = await queryInterface.sequelize.query(
      'SELECT name FROM master_dropdown_values WHERE typeCode = :typeCode',
      { replacements: { typeCode: TYPE_CODE }, type: Sequelize.QueryTypes.SELECT }
    );
    const existingNames = new Set(existing.map((row) => row.name.toLowerCase()));
    const now = new Date();
    const rows = NAMES.filter((name) => !existingNames.has(name.toLowerCase())).map((name) => ({
      typeCode: TYPE_CODE,
      name,
      description: null,
      isSystem: false,
      createdBy: 0,
      createdAt: now,
      updatedAt: now,
    }));
    if (rows.length) await queryInterface.bulkInsert('master_dropdown_values', rows);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      'DELETE FROM master_dropdown_values WHERE typeCode = :typeCode AND name IN (:names)',
      { replacements: { typeCode: TYPE_CODE, names: NAMES } }
    );
  },
};
