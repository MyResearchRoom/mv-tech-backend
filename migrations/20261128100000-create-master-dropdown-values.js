'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('master_dropdown_values', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      typeCode: {
        type: Sequelize.STRING(50),
        allowNull: false,
      },
      name: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      description: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      // No FK: when a user is deleted, deleteUser sets this to 0
      createdBy: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      createdAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updatedAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
    });

    await queryInterface.addIndex('master_dropdown_values', ['typeCode', 'name'], {
      unique: true,
      name: 'uq_master_dropdown_type_name',
    });

    await queryInterface.addIndex('master_dropdown_values', ['createdBy'], {
      name: 'idx_master_dropdown_created_by',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('master_dropdown_values');
  },
};
