'use strict';

// Replaces the old tower-level inventory estimation with room-wise master list estimation.
// The old tables had no data, so they are dropped and created again.
//
//   prospect_estimations            one row per version (V1, V2 ...) of a tower's estimation
//   prospect_estimation_room_items  master list items + quantity per room (no price)
//   prospect_estimation_items       one ITEM row per master list item (total qty of all rooms,
//                                   price, GST) + OTHER_CHARGE rows (installation, transport ...)

const oldMigration = require('./20261127130000-create-prospect-estimations');

const timestamps = (Sequelize) => ({
  createdAt: { type: Sequelize.DATE, allowNull: false },
  updatedAt: { type: Sequelize.DATE, allowNull: false },
});

const userRef = (Sequelize) => ({
  type: Sequelize.INTEGER,
  allowNull: true,
  references: { model: 'users', key: 'id' },
  onDelete: 'SET NULL',
  onUpdate: 'CASCADE',
});

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.dropTable('prospect_estimation_items');
    await queryInterface.dropTable('prospect_estimations');

    await queryInterface.createTable('prospect_estimations', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      prospectId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospects', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      prospectProjectId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_projects', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      towerId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_towers', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      estimationCode: { type: Sequelize.STRING(50), allowNull: false, unique: true },
      version: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      status: {
        type: Sequelize.ENUM('DRAFT', 'SENT', 'APPROVED', 'REJECTED', 'SUPERSEDED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      copiedFromEstimationId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'prospect_estimations', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      subTotal: money(Sequelize),
      gstTotal: money(Sequelize),
      grandTotal: money(Sequelize),
      sentAt: { type: Sequelize.DATE, allowNull: true },
      sentBy: userRef(Sequelize),
      approvedAt: { type: Sequelize.DATE, allowNull: true },
      approvedBy: userRef(Sequelize),
      rejectedAt: { type: Sequelize.DATE, allowNull: true },
      rejectedBy: userRef(Sequelize),
      rejectedReason: { type: Sequelize.STRING(500), allowNull: true },
      remarks: { type: Sequelize.TEXT, allowNull: true },
      createdBy: userRef(Sequelize),
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('prospect_estimations', ['towerId', 'version'], {
      unique: true,
      name: 'uq_prospect_estimations_tower_version',
    });
    await queryInterface.addIndex('prospect_estimations', ['prospectId']);
    await queryInterface.addIndex('prospect_estimations', ['prospectProjectId']);
    await queryInterface.addIndex('prospect_estimations', ['status']);

    await queryInterface.createTable('prospect_estimation_room_items', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      estimationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_estimations', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },

      masterListId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'master_list', key: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      },

      floorId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'prospect_tower_floors', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      unitId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'prospect_units', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      roomId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'prospect_unit_rooms', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      floorLabel: { type: Sequelize.STRING(20), allowNull: true },
      unitNo: { type: Sequelize.STRING(20), allowNull: true },
      roomName: { type: Sequelize.STRING(100), allowNull: true },
      quantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 1 },
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('prospect_estimation_room_items', ['estimationId', 'roomId', 'masterListId'], {
      unique: true,
      name: 'uq_estimation_room_items_room_item',
    });
    await queryInterface.addIndex('prospect_estimation_room_items', ['estimationId', 'masterListId'], {
      name: 'idx_estimation_room_items_item',
    });
    await queryInterface.addIndex('prospect_estimation_room_items', ['roomId']);
    await queryInterface.addIndex('prospect_estimation_room_items', ['unitId']);
    await queryInterface.addIndex('prospect_estimation_room_items', ['floorId']);

    await queryInterface.createTable('prospect_estimation_items', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      estimationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_estimations', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      lineType: { type: Sequelize.ENUM('ITEM', 'OTHER_CHARGE'), allowNull: false },
      masterListId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'master_list', key: 'id' },
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      },
      // ITEM: copied from master_list. OTHER_CHARGE: entered by the user.
      itemCode: { type: Sequelize.STRING(50), allowNull: true },
      name: { type: Sequelize.STRING(255), allowNull: false },
      brand: { type: Sequelize.STRING(150), allowNull: true },
      modelNumber: { type: Sequelize.STRING(100), allowNull: true },
      hsnCode: { type: Sequelize.STRING(20), allowNull: true },
      unit: { type: Sequelize.STRING(50), allowNull: true },
      // ITEM: sum of the room quantities. OTHER_CHARGE: entered by the user.
      quantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      unitPrice: money(Sequelize),
      gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      taxableAmount: money(Sequelize),
      gstAmount: money(Sequelize),
      totalPrice: money(Sequelize),
      remarks: { type: Sequelize.STRING(255), allowNull: true },
      ...timestamps(Sequelize),
    });
    // one ITEM row per master list item (charges have NULL masterListId, which MySQL allows to repeat)
    await queryInterface.addIndex('prospect_estimation_items', ['estimationId', 'masterListId'], {
      unique: true,
      name: 'uq_estimation_items_master_list',
    });
    await queryInterface.addIndex('prospect_estimation_items', ['masterListId']);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('prospect_estimation_items');
    await queryInterface.dropTable('prospect_estimation_room_items');
    await queryInterface.dropTable('prospect_estimations');
    await oldMigration.up(queryInterface, Sequelize);
  },
};
