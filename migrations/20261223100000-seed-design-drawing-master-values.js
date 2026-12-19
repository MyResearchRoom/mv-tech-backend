'use strict';

// Seeds default master_dropdown_values for Design & Drawings:
// - DRAWING_TYPE: Detector layout (has GFC stage), SLD (description = NO_GFC)
// - DRAWING_LEVEL_TYPE: All floors, Typical floor, Refuge floor, Basement, Ground floor, Podium, Terrace

const DRAWING_TYPES = [
  { name: 'Detector layout', description: null },
  { name: 'SLD', description: 'NO_GFC' },
];

const LEVEL_TYPES = [
  'All floors',
  'Typical floor',
  'Refuge floor',
  'Basement',
  'Ground floor',
  'Podium',
  'Terrace',
];

async function seedType(queryInterface, Sequelize, typeCode, items, transaction) {
  const existing = await queryInterface.sequelize.query(
    'SELECT name FROM master_dropdown_values WHERE typeCode = :typeCode',
    { replacements: { typeCode }, type: Sequelize.QueryTypes.SELECT, transaction }
  );
  const existingNames = new Set(existing.map((row) => String(row.name || '').toLowerCase()));
  const now = new Date();

  const rows = items
    .filter((item) => !existingNames.has(item.name.toLowerCase()))
    .map((item) => ({
      typeCode,
      name: item.name,
      description: item.description ?? null,
      isSystem: false,
      createdBy: 0,
      createdAt: now,
      updatedAt: now,
    }));

  if (rows.length) {
    await queryInterface.bulkInsert('master_dropdown_values', rows, { transaction });
  }
}

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await seedType(queryInterface, Sequelize, 'DRAWING_TYPE', DRAWING_TYPES, transaction);
      await seedType(
        queryInterface,
        Sequelize,
        'DRAWING_LEVEL_TYPE',
        LEVEL_TYPES.map((name) => ({ name, description: null })),
        transaction
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        'DELETE FROM master_dropdown_values WHERE typeCode = :typeCode AND name IN (:names)',
        {
          replacements: { typeCode: 'DRAWING_TYPE', names: DRAWING_TYPES.map((t) => t.name) },
          transaction,
        }
      );
      await queryInterface.sequelize.query(
        'DELETE FROM master_dropdown_values WHERE typeCode = :typeCode AND name IN (:names)',
        {
          replacements: { typeCode: 'DRAWING_LEVEL_TYPE', names: LEVEL_TYPES },
          transaction,
        }
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
