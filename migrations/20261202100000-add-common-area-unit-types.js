'use strict';



const {
  COMMON_AREA_ROOM_TYPE,
  COMMON_SPACE_CODE,
  isCommonAreaType,
} = require('../utils/commonArea');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const { QueryTypes } = Sequelize;
    const transaction = await queryInterface.sequelize.transaction();
    const select = (sql, replacements = {}) =>
      queryInterface.sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction });

    try {
      const now = new Date();

      // 1. flag column
      const columns = await queryInterface.describeTable('unit_types');
      if (!columns.isCommonArea) {
        await queryInterface.addColumn(
          'unit_types',
          'isCommonArea',
          { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false, after: 'combinesCount' },
          { transaction }
        );
      }

      // 2. ROOM_TYPE "Common Area"
      const findRoomType = async () => (await select(
        "SELECT id FROM master_dropdown_values WHERE typeCode = 'ROOM_TYPE' AND LOWER(name) = LOWER(:name) LIMIT 1",
        { name: COMMON_AREA_ROOM_TYPE }
      ))[0];
      let roomType = await findRoomType();
      if (!roomType) {
        await queryInterface.bulkInsert('master_dropdown_values', [{
          typeCode: 'ROOM_TYPE',
          name: COMMON_AREA_ROOM_TYPE,
          description: 'Default room of common-area unit types (lobby, corridor ...)',
          isSystem: true,
          createdBy: 0,
          createdAt: now,
          updatedAt: now,
        }], { transaction });
        roomType = await findRoomType();
      } else {
        await queryInterface.bulkUpdate('master_dropdown_values', { isSystem: true }, { id: roomType.id }, { transaction });
      }

      // 3. global COMMON_SPACE unit type
      const commonSpace = await select(
        'SELECT id FROM unit_types WHERE prospectProjectId IS NULL AND code = :code LIMIT 1',
        { code: COMMON_SPACE_CODE }
      );
      if (!commonSpace.length) {
        await queryInterface.bulkInsert('unit_types', [{
          prospectProjectId: null,
          code: COMMON_SPACE_CODE,
          name: 'Common Space',
          category: 'AMENITY',
          layoutKind: 'SIMPLE',
          levels: 1,
          combinesCount: 1,
          isCommonArea: true,
          createdAt: now,
          updatedAt: now,
        }], { transaction });
      }

      // 4. flag every common-area type (COMMON_SPACE included) and give the ones
      //    without default rooms one Common Area room
      const types = await select('SELECT id, code, name FROM unit_types');
      const commonIds = types.filter((type) => isCommonAreaType(type)).map((type) => type.id);

      if (commonIds.length) {
        await queryInterface.bulkUpdate('unit_types', { isCommonArea: true }, { id: commonIds }, { transaction });

        const withRooms = new Set((await select(
          'SELECT DISTINCT unitTypeId FROM unit_type_rooms WHERE unitTypeId IN (:ids)',
          { ids: commonIds }
        )).map((row) => row.unitTypeId));

        const rows = commonIds
          .filter((id) => !withRooms.has(id))
          .map((unitTypeId) => ({
            unitTypeId,
            roomTypeId: roomType.id,
            roomCount: 1,
            levelNo: 1,
            sortOrder: 1,
            createdAt: now,
            updatedAt: now,
          }));
        if (rows.length) await queryInterface.bulkInsert('unit_type_rooms', rows, { transaction });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  // Removes COMMON_SPACE and the Common Area room type only when nothing uses them.
  async down(queryInterface, Sequelize) {
    const { QueryTypes } = Sequelize;
    const transaction = await queryInterface.sequelize.transaction();
    const select = (sql, replacements = {}) =>
      queryInterface.sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction });

    try {
      const [commonSpace] = await select(
        'SELECT id FROM unit_types WHERE prospectProjectId IS NULL AND code = :code',
        { code: COMMON_SPACE_CODE }
      );
      if (commonSpace) {
        const [used] = await select('SELECT id FROM prospect_units WHERE unitTypeId = :id LIMIT 1', { id: commonSpace.id });
        // its unit_type_rooms rows are removed by ON DELETE CASCADE
        if (!used) await queryInterface.bulkDelete('unit_types', { id: commonSpace.id }, { transaction });
      }

      const [roomType] = await select(
        "SELECT id FROM master_dropdown_values WHERE typeCode = 'ROOM_TYPE' AND name = :name",
        { name: COMMON_AREA_ROOM_TYPE }
      );
      if (roomType) {
        const [used] = await select(
          `SELECT id FROM unit_type_rooms WHERE roomTypeId = :id
           UNION ALL SELECT id FROM prospect_unit_rooms WHERE roomTypeId = :id LIMIT 1`,
          { id: roomType.id }
        );
        if (!used) await queryInterface.bulkDelete('master_dropdown_values', { id: roomType.id }, { transaction });
      }

      await queryInterface.removeColumn('unit_types', 'isCommonArea', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
