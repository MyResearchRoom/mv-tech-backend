'use strict';

// prospect_tower_floors:
//   + floorType values COMMERCIAL, MEZZANINE, PARKING, AMENITY
//   + entryMode, copiedFromFloorId, remarks
//   - units1Rk, units1Bhk, units2Bhk, units3Bhk, units4Bhk
//
// Existing counts are converted into prospect_units rows BEFORE the columns are dropped.
// Must run after: create-unit-types, create-prospect-units.

const OLD_FLOOR_TYPES = ['BASEMENT', 'PODIUM', 'GROUND', 'TYPICAL', 'REFUGE', 'TERRACE', 'SERVICE'];
const NEW_FLOOR_TYPES = [...OLD_FLOOR_TYPES, 'COMMERCIAL', 'MEZZANINE', 'PARKING', 'AMENITY'];

// old column -> unit_types.code (in the order units are placed on the floor)
const LEGACY_COLUMNS = {
  units1Rk: '1RK',
  units1Bhk: '1BHK',
  units2Bhk: '2BHK',
  units3Bhk: '3BHK',
  units4Bhk: '4BHK',
};

const COPIED_FROM_FK = 'fk_prospect_tower_floors_copied_from';

const pad2 = (n) => String(n).padStart(2, '0');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // 1. widen floorType
      await queryInterface.changeColumn(
        'prospect_tower_floors',
        'floorType',
        {
          type: Sequelize.ENUM(...NEW_FLOOR_TYPES),
          allowNull: false,
          defaultValue: 'TYPICAL',
        },
        { transaction }
      );

      // 2. new columns
      await queryInterface.addColumn(
        'prospect_tower_floors',
        'entryMode',
        {
          type: Sequelize.ENUM('QUICK', 'DETAILED'),
          allowNull: false,
          defaultValue: 'QUICK',
          after: 'floorLabel',
        },
        { transaction }
      );
      await queryInterface.addColumn(
        'prospect_tower_floors',
        'copiedFromFloorId',
        { type: Sequelize.INTEGER, allowNull: true, after: 'entryMode' },
        { transaction }
      );
      await queryInterface.addConstraint('prospect_tower_floors', {
        fields: ['copiedFromFloorId'],
        type: 'foreign key',
        name: COPIED_FROM_FK,
        references: { table: 'prospect_tower_floors', field: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
        transaction,
      });
      await queryInterface.addColumn(
        'prospect_tower_floors',
        'remarks',
        { type: Sequelize.STRING(255), allowNull: true, after: 'copiedFromFloorId' },
        { transaction }
      );

      // 3. move old counts into prospect_units
      const [types] = await queryInterface.sequelize.query(
        'SELECT id, code FROM unit_types WHERE prospectProjectId IS NULL',
        { transaction }
      );
      const typeIdByCode = Object.fromEntries(types.map((t) => [t.code, t.id]));

      const [floors] = await queryInterface.sequelize.query(
        `SELECT id, towerId, floorLabel, ${Object.keys(LEGACY_COLUMNS).join(', ')}
           FROM prospect_tower_floors
          ORDER BY towerId, floorNo`,
        { transaction }
      );

      const now = new Date();
      const units = [];
      for (const floor of floors) {
        let position = 0;
        for (const [column, code] of Object.entries(LEGACY_COLUMNS)) {
          const count = Number(floor[column]) || 0;
          for (let i = 0; i < count; i++) {
            position += 1;
            units.push({
              towerId: floor.towerId,
              floorId: floor.id,
              unitTypeId: typeIdByCode[code],
              unitNo: `${floor.floorLabel}${pad2(position)}`,
              positionNo: position,
              positionSpan: 1,
              status: 'PLANNED',
              mergedIntoUnitId: null,
              meta: null,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
      }
      if (units.length) {
        await queryInterface.bulkInsert('prospect_units', units, { transaction });
      }

      // 4. drop the fixed unit columns
      for (const column of Object.keys(LEGACY_COLUMNS)) {
        await queryInterface.removeColumn('prospect_tower_floors', column, { transaction });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // 1. restore count columns and refill them from prospect_units
      let after = 'floorLabel';
      for (const column of Object.keys(LEGACY_COLUMNS)) {
        await queryInterface.addColumn(
          'prospect_tower_floors',
          column,
          { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, after },
          { transaction }
        );
        after = column;
      }

      for (const [column, code] of Object.entries(LEGACY_COLUMNS)) {
        await queryInterface.sequelize.query(
          `UPDATE prospect_tower_floors f
              SET f.${column} = (
                SELECT COUNT(*)
                  FROM prospect_units u
                  JOIN unit_types t ON t.id = u.unitTypeId
                 WHERE u.floorId = f.id
                   AND t.code = :code
                   AND u.status NOT IN ('MERGED', 'CANCELLED')
              )`,
          { replacements: { code }, transaction }
        );
      }

      // 2. remove new columns
      await queryInterface.removeConstraint('prospect_tower_floors', COPIED_FROM_FK, { transaction });
      await queryInterface.removeColumn('prospect_tower_floors', 'copiedFromFloorId', { transaction });
      await queryInterface.removeColumn('prospect_tower_floors', 'remarks', { transaction });
      await queryInterface.removeColumn('prospect_tower_floors', 'entryMode', { transaction });

      // 3. shrink floorType back (new values fall back to SERVICE)
      await queryInterface.sequelize.query(
        `UPDATE prospect_tower_floors
            SET floorType = 'SERVICE'
          WHERE floorType IN ('COMMERCIAL', 'MEZZANINE', 'PARKING', 'AMENITY')`,
        { transaction }
      );
      await queryInterface.changeColumn(
        'prospect_tower_floors',
        'floorType',
        {
          type: Sequelize.ENUM(...OLD_FLOOR_TYPES),
          allowNull: false,
          defaultValue: 'TYPICAL',
        },
        { transaction }
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
