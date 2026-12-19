'use strict';



const FLOOR_TYPES = [
  'BASEMENT', 'PODIUM', 'GROUND', 'TYPICAL', 'REFUGE', 'TERRACE', 'SERVICE',
  'COMMERCIAL', 'MEZZANINE', 'PARKING', 'AMENITY',
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.addColumn(
        'master_dropdown_values',
        'isSystem',
        { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false, after: 'description' },
        { transaction }
      );

      const existing = await queryInterface.sequelize.query(
        "SELECT name FROM master_dropdown_values WHERE typeCode = 'FLOOR_TYPE'",
        { type: Sequelize.QueryTypes.SELECT, transaction }
      );
      const existingNames = new Set(existing.map((row) => row.name.toUpperCase()));

      const now = new Date();
      const rows = FLOOR_TYPES
        .filter((name) => !existingNames.has(name))
        .map((name) => ({
          typeCode: 'FLOOR_TYPE',
          name,
          description: null,
          isSystem: true,
          createdBy: 0,
          createdAt: now,
          updatedAt: now,
        }));
      if (rows.length) await queryInterface.bulkInsert('master_dropdown_values', rows, { transaction });

      // values that already existed become system values too
      await queryInterface.bulkUpdate(
        'master_dropdown_values',
        { isSystem: true },
        { typeCode: 'FLOOR_TYPE', name: { [Sequelize.Op.in]: FLOOR_TYPES } },
        { transaction }
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.bulkDelete(
        'master_dropdown_values',
        { typeCode: 'FLOOR_TYPE', name: { [Sequelize.Op.in]: FLOOR_TYPES } },
        { transaction }
      );
      await queryInterface.removeColumn('master_dropdown_values', 'isSystem', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
