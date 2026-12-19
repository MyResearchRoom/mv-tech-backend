'use strict';

const flat = (bedrooms, { study = 0, bathrooms = bedrooms, balcony = 1 } = {}) => [
  ['Bedroom', bedrooms, 1],
  ...(study ? [['Study', study, 1]] : []),
  ['Hall', 1, 1],
  ['Kitchen', 1, 1],
  ['Bathroom', bathrooms, 1],
  ...(balcony ? [['Balcony', balcony, 1]] : []),
];

const duplex = (bedrooms, { study = 0 } = {}) => [
  ['Hall', 1, 1],
  ['Kitchen', 1, 1],
  ['Bathroom', 1, 1],
  ['Bedroom', bedrooms, 2],
  ...(study ? [['Study', study, 2]] : []),
  ['Bathroom', bedrooms, 2],
  ['Balcony', 1, 2],
];

const triplex = (level2Bedrooms, level3Bedrooms) => [
  ['Hall', 1, 1],
  ['Kitchen', 1, 1],
  ['Bathroom', 1, 1],
  ['Bedroom', level2Bedrooms, 2],
  ['Bathroom', level2Bedrooms, 2],
  ['Bedroom', level3Bedrooms, 3],
  ['Bathroom', level3Bedrooms, 3],
  ['Balcony', 1, 3],
];

// unit_types.code -> rooms. Commercial types (SHOP, OFFICE ...) have no rooms.
const TEMPLATES = {
  '1RK': [['Bedroom', 1, 1], ['Kitchen', 1, 1], ['Bathroom', 1, 1]],
  '1BHK': flat(1),
  '1.5BHK': flat(1, { study: 1 }),
  '2BHK': flat(2),
  '2.5BHK': flat(2, { study: 1 }),
  '3BHK': flat(3),
  '3.5BHK': flat(3, { study: 1 }),
  '4BHK': flat(4),
  '5BHK': flat(5),
  // 'PENTHOUSE': [...flat(4), ['Pooja', 1, 1]],
  'DUPLEX_2BHK': duplex(2),
  'DUPLEX_2.5BHK': duplex(2, { study: 1 }),
  'DUPLEX_3BHK': duplex(3),
  'DUPLEX_3.5BHK': duplex(3, { study: 1 }),
  'DUPLEX_4BHK': duplex(4),
  'DUPLEX_5BHK': duplex(5),
  // 'DUPLEX_PH': [...duplex(4), ['Pooja', 1, 1]],
  'TRIPLEX_4BHK': triplex(2, 2),
  'TRIPLEX_5BHK': triplex(3, 2),
  'JODI_3BHK': flat(3, { balcony: 2 }),
  'JODI_4BHK': flat(4, { balcony: 2 }),
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('unit_type_rooms', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      unitTypeId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'unit_types', key: 'id' },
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
      roomCount: {
        type: Sequelize.TINYINT.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      },
      // which floor of a duplex / triplex the rooms are on (1 for normal flats)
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

    await queryInterface.addIndex('unit_type_rooms', ['unitTypeId', 'roomTypeId', 'levelNo'], {
      unique: true,
      name: 'uq_unit_type_rooms_type_room_level',
    });

    const { QueryTypes } = Sequelize;
    const roomTypes = await queryInterface.sequelize.query(
      "SELECT id, name FROM master_dropdown_values WHERE typeCode = 'ROOM_TYPE'",
      { type: QueryTypes.SELECT }
    );
    const roomTypeId = new Map(roomTypes.map((r) => [r.name.toLowerCase(), r.id]));

    const unitTypes = await queryInterface.sequelize.query(
      'SELECT id, code FROM unit_types WHERE prospectProjectId IS NULL',
      { type: QueryTypes.SELECT }
    );

    const now = new Date();
    const rows = [];
    for (const unitType of unitTypes) {
      const template = TEMPLATES[unitType.code];
      if (!template) continue;
      template.forEach(([roomName, roomCount, levelNo], index) => {
        const id = roomTypeId.get(roomName.toLowerCase());
        if (!id) return; // room type was removed from the master
        rows.push({
          unitTypeId: unitType.id,
          roomTypeId: id,
          roomCount,
          levelNo,
          sortOrder: index + 1,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
    if (rows.length) await queryInterface.bulkInsert('unit_type_rooms', rows);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('unit_type_rooms');
  },
};
