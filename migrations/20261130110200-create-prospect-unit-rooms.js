'use strict';

// Actual rooms of each flat. One row per physical room ("Bedroom 1", "Bedroom 2", "Study" ...).
// Rows are copied from unit_type_rooms when a flat is created and can then be changed per flat.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('prospect_unit_rooms', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      unitId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_units', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      // master_dropdown_values row with typeCode ROOM_TYPE
      roomTypeId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'master_dropdown_values', key: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      },
      name: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      // which floor of a duplex / triplex the room is on (1 for normal flats)
      levelNo: {
        type: Sequelize.TINYINT.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      },
      sortOrder: {
        type: Sequelize.SMALLINT.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('prospect_unit_rooms', ['unitId'], {
      name: 'idx_prospect_unit_rooms_unit',
    });
    await queryInterface.addIndex('prospect_unit_rooms', ['roomTypeId'], {
      name: 'idx_prospect_unit_rooms_room_type',
    });

    // ---- give flats that already exist the rooms of their unit type ----
    const { QueryTypes } = Sequelize;
    const templateRows = await queryInterface.sequelize.query(
      `SELECT r.unitTypeId, r.roomTypeId, r.roomCount, r.levelNo, m.name AS roomTypeName
       FROM unit_type_rooms r
       JOIN master_dropdown_values m ON m.id = r.roomTypeId
       ORDER BY r.unitTypeId, r.sortOrder, r.id`,
      { type: QueryTypes.SELECT }
    );
    if (!templateRows.length) return;

    const templates = new Map();
    for (const row of templateRows) {
      if (!templates.has(row.unitTypeId)) templates.set(row.unitTypeId, []);
      templates.get(row.unitTypeId).push(row);
    }

    // "Bedroom 1", "Bedroom 2" when there is more than one of a type, else just "Bedroom"
    const expand = (template) => {
      const totals = {};
      template.forEach((r) => { totals[r.roomTypeId] = (totals[r.roomTypeId] || 0) + r.roomCount; });
      const counters = {};
      const rooms = [];
      template.forEach((r) => {
        for (let i = 0; i < r.roomCount; i++) {
          counters[r.roomTypeId] = (counters[r.roomTypeId] || 0) + 1;
          rooms.push({
            roomTypeId: r.roomTypeId,
            name: totals[r.roomTypeId] > 1 ? `${r.roomTypeName} ${counters[r.roomTypeId]}` : r.roomTypeName,
            levelNo: r.levelNo,
            sortOrder: rooms.length + 1,
          });
        }
      });
      return rooms;
    };

    const units = await queryInterface.sequelize.query(
      'SELECT id, unitTypeId FROM prospect_units',
      { type: QueryTypes.SELECT }
    );

    const now = new Date();
    let batch = [];
    for (const unit of units) {
      const template = templates.get(unit.unitTypeId);
      if (!template) continue;
      expand(template).forEach((room) => {
        batch.push({ ...room, unitId: unit.id, createdAt: now, updatedAt: now });
      });
      if (batch.length >= 1000) {
        await queryInterface.bulkInsert('prospect_unit_rooms', batch);
        batch = [];
      }
    }
    if (batch.length) await queryInterface.bulkInsert('prospect_unit_rooms', batch);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('prospect_unit_rooms');
  },
};
