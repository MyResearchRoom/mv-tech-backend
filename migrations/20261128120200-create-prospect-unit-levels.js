'use strict';

// Only used for MULTI_LEVEL units (duplex, shop + mezzanine).
// Level 1 is always the unit's own floor; level 2.. are the floors directly above it.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('prospect_unit_levels', {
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
      floorId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_tower_floors', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      levelNo: {
        type: Sequelize.TINYINT.UNSIGNED,
        allowNull: false,
      },
      carpetArea: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: true,
      },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('prospect_unit_levels', ['unitId', 'levelNo'], {
      unique: true,
      name: 'uq_prospect_unit_levels_unit_level',
    });
    await queryInterface.addIndex('prospect_unit_levels', ['unitId', 'floorId'], {
      unique: true,
      name: 'uq_prospect_unit_levels_unit_floor',
    });
    await queryInterface.addIndex('prospect_unit_levels', ['floorId'], {
      name: 'idx_prospect_unit_levels_floor',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('prospect_unit_levels');
  },
};
