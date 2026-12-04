'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('prospect_estimations', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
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
      estimationCode: {
        type: Sequelize.STRING(50),
        allowNull: false,
        unique: true,
      },
      version: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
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
      sentAt: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      totalCost: {
        type: Sequelize.DECIMAL(14, 2),
        allowNull: false,
        defaultValue: 0,
      },
      approvedBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      approvedAt: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      remarks: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      createdBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      createdAt: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: Sequelize.DATE,
        allowNull: false,
      },
    });

    await queryInterface.addIndex(
      'prospect_estimations',
      ['prospectProjectId', 'towerId', 'version'],
      { unique: true, name: 'uniq_estimation_project_tower_version' }
    );
    await queryInterface.addIndex('prospect_estimations', ['prospectId']);
    await queryInterface.addIndex('prospect_estimations', ['towerId']);

    await queryInterface.createTable('prospect_estimation_items', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      estimationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'prospect_estimations', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      lineType: {
        type: Sequelize.ENUM('INVENTORY', 'OTHER_CHARGE'),
        allowNull: false,
      },
      itemId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'inventory_items', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      itemCode: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      itemName: {
        type: Sequelize.STRING(200),
        allowNull: false,
      },
      brand: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      unit: {
        type: Sequelize.STRING(20),
        allowNull: false,
      },
      quantity: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 1,
      },
      unitCost: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0,
      },
      totalCost: {
        type: Sequelize.DECIMAL(14, 2),
        allowNull: false,
        defaultValue: 0,
      },
      source: {
        type: Sequelize.STRING(200),
        allowNull: true,
      },
      remarks: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      createdAt: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      updatedAt: {
        type: Sequelize.DATE,
        allowNull: false,
      },
    });

    await queryInterface.addIndex('prospect_estimation_items', ['estimationId']);
    await queryInterface.addIndex('prospect_estimation_items', ['itemId']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('prospect_estimation_items');
    await queryInterface.dropTable('prospect_estimations');
  },
};
