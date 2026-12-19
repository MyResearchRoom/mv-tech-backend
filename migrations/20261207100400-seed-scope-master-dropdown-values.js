'use strict';


const SCOPE_OPTIONS = {
  SCOPE_INCLUSION: [
    'Supply of materials as per BOQ',
    'Installation and fixing',
    'Cabling and conduiting',
    'Testing and commissioning',
    'Panel programming and configuration',
    'Transportation to site',
    'Loading and unloading at site',
    'As-built drawings',
    'Operation and maintenance manuals',
    'Training of client staff',
    'Fire NOC liaison support',
  ],
  SCOPE_EXCLUSION: [
    'Civil works (chasing, core cutting, making good)',
    'Painting and false ceiling work',
    'Scaffolding above 4 m height',
    'Power supply up to the panel',
    'Water supply and storage tanks',
    'Fire NOC fees and government charges',
    'Storage space and security at site',
    'Electrical work outside the BOQ',
    'Work at night or on holidays',
    'Third-party inspection charges',
  ],
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const existing = await queryInterface.sequelize.query(
        "SELECT typeCode, name FROM master_dropdown_values WHERE typeCode IN ('SCOPE_INCLUSION', 'SCOPE_EXCLUSION')",
        { type: Sequelize.QueryTypes.SELECT, transaction }
      );
      const existingKeys = new Set(existing.map((row) => `${row.typeCode}|${row.name.toLowerCase()}`));

      const now = new Date();
      const rows = Object.entries(SCOPE_OPTIONS).flatMap(([typeCode, names]) =>
        names
          .filter((name) => !existingKeys.has(`${typeCode}|${name.toLowerCase()}`))
          .map((name) => ({
            typeCode,
            name,
            description: null,
            isSystem: false,
            createdBy: 0,
            createdAt: now,
            updatedAt: now,
          }))
      );
      if (rows.length) await queryInterface.bulkInsert('master_dropdown_values', rows, { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  // Removes only the seeded options that no quotation uses.
  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      for (const [typeCode, names] of Object.entries(SCOPE_OPTIONS)) {
        await queryInterface.sequelize.query(
          `DELETE FROM master_dropdown_values
            WHERE typeCode = :typeCode AND name IN (:names)
              AND id NOT IN (SELECT masterDropdownId FROM (
                SELECT masterDropdownId FROM quotation_scopes WHERE masterDropdownId IS NOT NULL
              ) AS used)`,
          { replacements: { typeCode, names }, type: Sequelize.QueryTypes.DELETE, transaction }
        );
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
