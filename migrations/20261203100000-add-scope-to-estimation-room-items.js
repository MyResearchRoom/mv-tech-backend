'use strict';

// Floor-level estimation items (basement, podium, ground ... floors that have no rooms).
//
//   scope = ROOM   item placed in a room   (floorId, unitId, roomId set)
//   scope = FLOOR  item placed on a floor  (floorId set, unitId / roomId NULL)
//
// The column is needed because a ROOM row whose room and flat are deleted later also ends
// up with unitId / roomId NULL and must not be read as a floor-level row.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('prospect_estimation_room_items');
    if (!columns.scope) {
      await queryInterface.addColumn('prospect_estimation_room_items', 'scope', {
        type: Sequelize.ENUM('ROOM', 'FLOOR'),
        allowNull: false,
        defaultValue: 'ROOM',
        after: 'masterListId',
      });
    }
    await queryInterface.addIndex('prospect_estimation_room_items', ['estimationId', 'scope', 'floorId'], {
      name: 'idx_estimation_room_items_scope_floor',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('prospect_estimation_room_items', 'idx_estimation_room_items_scope_floor');
    await queryInterface.removeColumn('prospect_estimation_room_items', 'scope');
  },
};
