'use strict';

// Lower floors (between Ground and the first upper floor) can be any type, not only podiums.
//  1. master_dropdown_values: new typeCode LOWER_FLOOR_TYPE, seeded with PODIUM (system value)
//     and STILT. Users add more (Parking, Service floor ...) from the prospect form.
//  2. prospect_tower_floors.floorZone: BASEMENT / GROUND / LOWER / UPPER, so the code finds
//     a floor's place in the tower by its zone instead of by its type name.
//  3. Existing podium floors become LOWER floors and point to the LOWER_FLOOR_TYPE PODIUM value.
//     Their labels (P1, P2 ...) and floorType name (PODIUM) don't change.

const TYPE_CODE = 'LOWER_FLOOR_TYPE';
const SEED = [
  { name: 'PODIUM', isSystem: true },
  { name: 'STILT', isSystem: false },
];
const ZONES = ['BASEMENT', 'GROUND', 'LOWER', 'UPPER'];
const INDEX_NAME = 'idx_prospect_tower_floors_tower_zone';

const selectId = async (queryInterface, Sequelize, typeCode, name, transaction) => {
  const [row] = await queryInterface.sequelize.query(
    'SELECT id FROM master_dropdown_values WHERE typeCode = :typeCode AND name = :name LIMIT 1',
    { replacements: { typeCode, name }, type: Sequelize.QueryTypes.SELECT, transaction }
  );
  return row ? row.id : null;
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // 1. seed LOWER_FLOOR_TYPE values
      const existing = await queryInterface.sequelize.query(
        'SELECT name FROM master_dropdown_values WHERE typeCode = :typeCode',
        { replacements: { typeCode: TYPE_CODE }, type: Sequelize.QueryTypes.SELECT, transaction }
      );
      const existingNames = new Set(existing.map((row) => row.name.toUpperCase()));
      const now = new Date();
      const rows = SEED
        .filter(({ name }) => !existingNames.has(name))
        .map(({ name, isSystem }) => ({
          typeCode: TYPE_CODE,
          name,
          description: null,
          isSystem,
          createdBy: 0,
          createdAt: now,
          updatedAt: now,
        }));
      if (rows.length) await queryInterface.bulkInsert('master_dropdown_values', rows, { transaction });

      // 2. floorZone
      const table = await queryInterface.describeTable('prospect_tower_floors');
      if (!table.floorZone) {
        await queryInterface.addColumn(
          'prospect_tower_floors',
          'floorZone',
          { type: Sequelize.ENUM(...ZONES), allowNull: false, defaultValue: 'UPPER', after: 'floorTypeId' },
          { transaction }
        );
        await queryInterface.addIndex('prospect_tower_floors', ['towerId', 'floorZone'], {
          name: INDEX_NAME,
          transaction,
        });
      }
      await queryInterface.sequelize.query(
        `UPDATE prospect_tower_floors
            SET floorZone = CASE floorType
              WHEN 'BASEMENT' THEN 'BASEMENT'
              WHEN 'GROUND' THEN 'GROUND'
              WHEN 'PODIUM' THEN 'LOWER'
              ELSE 'UPPER' END`,
        { transaction }
      );

      // 3. podium floors -> LOWER_FLOOR_TYPE PODIUM
      const podiumId = await selectId(queryInterface, Sequelize, TYPE_CODE, 'PODIUM', transaction);
      await queryInterface.sequelize.query(
        "UPDATE prospect_tower_floors SET floorTypeId = :podiumId, floorType = 'PODIUM' WHERE floorZone = 'LOWER'",
        { replacements: { podiumId }, transaction }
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
      // every lower floor (stilt ...) goes back to a FLOOR_TYPE podium; labels are kept
      const podiumId = await selectId(queryInterface, Sequelize, 'FLOOR_TYPE', 'PODIUM', transaction);
      const table = await queryInterface.describeTable('prospect_tower_floors');
      if (table.floorZone) {
        await queryInterface.sequelize.query(
          "UPDATE prospect_tower_floors SET floorTypeId = :podiumId, floorType = 'PODIUM' WHERE floorZone = 'LOWER'",
          { replacements: { podiumId }, transaction }
        );
        await queryInterface.removeIndex('prospect_tower_floors', INDEX_NAME, { transaction });
        await queryInterface.removeColumn('prospect_tower_floors', 'floorZone', { transaction });
      }

      await queryInterface.bulkDelete('master_dropdown_values', { typeCode: TYPE_CODE }, { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
