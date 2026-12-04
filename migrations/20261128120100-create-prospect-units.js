'use strict';

// One row per saleable unit (flat, shop, office, duplex, Jodi).
// A duplex is stored ONCE on its entry (lower) floor; its floors live in prospect_unit_levels.
// A Jodi is ONE row that occupies `positionSpan` positions on its floor.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('prospect_units', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      towerId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_towers', key: 'id' },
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
      unitTypeId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'unit_types', key: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      },
      unitNo: {
        type: Sequelize.STRING(20),
        allowNull: false,
      },
      positionNo: {
        type: Sequelize.SMALLINT.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      },
      positionSpan: {
        type: Sequelize.TINYINT.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      },
      status: {
        type: Sequelize.ENUM('PLANNED', 'ACTIVE', 'MERGED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'PLANNED',
      },
      mergedIntoUnitId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'prospect_units', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      meta: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('prospect_units', ['towerId', 'unitNo'], {
      unique: true,
      name: 'uq_prospect_units_tower_unit_no',
    });
    await queryInterface.addIndex('prospect_units', ['floorId', 'positionNo'], {
      name: 'idx_prospect_units_floor_position',
    });
    await queryInterface.addIndex('prospect_units', ['unitTypeId'], {
      name: 'idx_prospect_units_unit_type',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('prospect_units');
  },
};
