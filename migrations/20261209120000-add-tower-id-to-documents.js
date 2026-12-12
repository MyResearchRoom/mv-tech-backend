'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('documents', 'towerId', {
      type: Sequelize.INTEGER,
      allowNull: true,
      after: 'ownerId',
      references: {
        model: 'prospect_towers',
        key: 'id',
      },
      onDelete: 'SET NULL',
      onUpdate: 'CASCADE',
    });

    await queryInterface.addIndex('documents', ['towerId'], {
      name: 'documents_tower_id_idx',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('documents', 'documents_tower_id_idx');
    await queryInterface.removeColumn('documents', 'towerId');
  },
};
