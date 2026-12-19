'use strict';

// prospect_tower_floors:
//   floorType: ENUM -> VARCHAR(150), so user-added FLOOR_TYPE master values fit.
//              It keeps a copy of the master name (like occupancy / status on towers).
//   + floorTypeId -> master_dropdown_values (typeCode FLOOR_TYPE), filled for existing rows.
// Must run after: 20261201110000-add-is-system-and-seed-floor-types.

const OLD_FLOOR_TYPES = [
  'BASEMENT', 'PODIUM', 'GROUND', 'TYPICAL', 'REFUGE', 'TERRACE', 'SERVICE',
  'COMMERCIAL', 'MEZZANINE', 'PARKING', 'AMENITY',
];
const FK_NAME = 'fk_prospect_tower_floors_floorTypeId_master';
const INDEX_NAME = 'idx_prospect_tower_floors_floor_type_id';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.changeColumn(
        'prospect_tower_floors',
        'floorType',
        { type: Sequelize.STRING(150), allowNull: false, defaultValue: 'TYPICAL' },
        { transaction }
      );

      await queryInterface.addColumn(
        'prospect_tower_floors',
        'floorTypeId',
        { type: Sequelize.INTEGER, allowNull: true, after: 'floorType' },
        { transaction }
      );

      await queryInterface.sequelize.query(
        `UPDATE prospect_tower_floors f
           JOIN master_dropdown_values m
             ON m.typeCode = 'FLOOR_TYPE' AND m.name = f.floorType
            SET f.floorTypeId = m.id`,
        { transaction }
      );

      const [[{ missing }]] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) AS missing FROM prospect_tower_floors WHERE floorTypeId IS NULL',
        { transaction }
      );
      if (Number(missing) > 0) {
        throw new Error(`${missing} floor(s) have a floorType with no FLOOR_TYPE master value. Run the seed migration first.`);
      }

      // every floor must have a type; a type in use can't be deleted
      await queryInterface.changeColumn(
        'prospect_tower_floors',
        'floorTypeId',
        { type: Sequelize.INTEGER, allowNull: false },
        { transaction }
      );
      await queryInterface.addIndex('prospect_tower_floors', ['floorTypeId'], {
        name: INDEX_NAME,
        transaction,
      });
      await queryInterface.addConstraint('prospect_tower_floors', {
        fields: ['floorTypeId'],
        type: 'foreign key',
        name: FK_NAME,
        references: { table: 'master_dropdown_values', field: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
        transaction,
      });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.removeConstraint('prospect_tower_floors', FK_NAME, { transaction });
      await queryInterface.removeIndex('prospect_tower_floors', INDEX_NAME, { transaction });
      await queryInterface.removeColumn('prospect_tower_floors', 'floorTypeId', { transaction });

      // user-added floor types don't fit the ENUM: they fall back to TYPICAL
      await queryInterface.bulkUpdate(
        'prospect_tower_floors',
        { floorType: 'TYPICAL' },
        { floorType: { [Sequelize.Op.notIn]: OLD_FLOOR_TYPES } },
        { transaction }
      );
      await queryInterface.changeColumn(
        'prospect_tower_floors',
        'floorType',
        { type: Sequelize.ENUM(...OLD_FLOOR_TYPES), allowNull: false, defaultValue: 'TYPICAL' },
        { transaction }
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
