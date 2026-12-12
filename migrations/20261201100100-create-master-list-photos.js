'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('master_list_photos', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      masterListId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'master_list', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      photo: {
        type: Sequelize.BLOB('long'),
        allowNull: false,
      },
      photoContentType: {
        type: Sequelize.STRING(100),
        allowNull: false,
      },
      addedBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('master_list_photos', ['masterListId']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('master_list_photos');
  },
};
