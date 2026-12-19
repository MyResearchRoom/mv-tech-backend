'use strict';


const GLOBAL_TYPES = [
  // code,         name,                 category,      layoutKind,    levels, combinesCount
  ['1RK',          '1 RK',               'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['1BHK',         '1 BHK',              'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['1.5BHK',       '1.5 BHK',            'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['2BHK',         '2 BHK',              'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['2.5BHK',       '2.5 BHK',            'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['3BHK',         '3 BHK',              'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['3.5BHK',       '3.5 BHK',            'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['4BHK',         '4 BHK',              'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['5BHK',         '5 BHK',              'RESIDENTIAL', 'SIMPLE',      1, 1],
  ['PENTHOUSE',    'Penthouse',          'RESIDENTIAL', 'SIMPLE',      1, 1],
  // Duplex: one unit spread over 2 floors (internal staircase)
  ['DUPLEX_2BHK',  '2 BHK Duplex',       'RESIDENTIAL', 'MULTI_LEVEL', 2, 1],
  ['DUPLEX_2.5BHK','2.5 BHK Duplex',     'RESIDENTIAL', 'MULTI_LEVEL', 2, 1],
  ['DUPLEX_3BHK',  '3 BHK Duplex',       'RESIDENTIAL', 'MULTI_LEVEL', 2, 1],
  ['DUPLEX_3.5BHK','3.5 BHK Duplex',     'RESIDENTIAL', 'MULTI_LEVEL', 2, 1],
  ['DUPLEX_4BHK',  '4 BHK Duplex',       'RESIDENTIAL', 'MULTI_LEVEL', 2, 1],
  ['DUPLEX_5BHK',  '5 BHK Duplex',       'RESIDENTIAL', 'MULTI_LEVEL', 2, 1],
  ['DUPLEX_PH',    'Duplex Penthouse',   'RESIDENTIAL', 'MULTI_LEVEL', 2, 1],
  // Triplex: one unit spread over 3 floors
  ['TRIPLEX_4BHK', '4 BHK Triplex',      'RESIDENTIAL', 'MULTI_LEVEL', 3, 1],
  ['TRIPLEX_5BHK', '5 BHK Triplex',      'RESIDENTIAL', 'MULTI_LEVEL', 3, 1],
  ['JODI_3BHK',    'Jodi 3 BHK (1+2)',   'RESIDENTIAL', 'COMBINED',    1, 2],
  ['JODI_4BHK',    'Jodi 4 BHK (2+2)',   'RESIDENTIAL', 'COMBINED',    1, 2],
  ['SHOP',         'Shop',               'COMMERCIAL',  'SIMPLE',      1, 1],
  ['SHOP_MEZZ',    'Shop + Mezzanine',   'COMMERCIAL',  'MULTI_LEVEL', 2, 1],
  ['OFFICE',       'Office',             'COMMERCIAL',  'SIMPLE',      1, 1],
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('unit_types', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      prospectProjectId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'prospect_projects', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      code: {
        type: Sequelize.STRING(30),
        allowNull: false,
      },
      name: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      category: {
        type: Sequelize.ENUM('RESIDENTIAL', 'COMMERCIAL', 'AMENITY', 'PARKING', 'OTHER'),
        allowNull: false,
        defaultValue: 'RESIDENTIAL',
      },
      layoutKind: {
        type: Sequelize.ENUM('SIMPLE', 'MULTI_LEVEL', 'COMBINED'),
        allowNull: false,
        defaultValue: 'SIMPLE',
      },
      levels: {
        type: Sequelize.TINYINT.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      },
      combinesCount: {
        type: Sequelize.TINYINT.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('unit_types', ['prospectProjectId', 'code'], {
      unique: true,
      name: 'uq_unit_types_project_code',
    });

    const now = new Date();
    await queryInterface.bulkInsert(
      'unit_types',
      GLOBAL_TYPES.map(([code, name, category, layoutKind, levels, combinesCount]) => ({
        prospectProjectId: null,
        code,
        name,
        category,
        layoutKind,
        levels,
        combinesCount,
        createdAt: now,
        updatedAt: now,
      }))
    );
  },

  async down(queryInterface) {
    await queryInterface.dropTable('unit_types');
  },
};
