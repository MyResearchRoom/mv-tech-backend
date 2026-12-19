'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('master_list', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      // Auto-generated: Item-01, Item-02 ... Item-10, Item-11 ...
      itemCode: {
        type: Sequelize.STRING(50),
        allowNull: false,
        unique: true,
      },
      productName: {
        type: Sequelize.STRING(255),
        allowNull: false,
      },
      brand: {
        type: Sequelize.STRING(150),
        allowNull: false,
      },
      hsnCode: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      productCategory: {
        type: Sequelize.STRING(150),
        allowNull: true,
      },
      gstRate: {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: true,
      },
      unit: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      itemGroup: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      itemType: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      modelNumber: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      createdBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('master_list', ['productName']);
    await queryInterface.addIndex('master_list', ['brand']);
    await queryInterface.addIndex('master_list', ['productCategory']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('master_list');
  },
};
