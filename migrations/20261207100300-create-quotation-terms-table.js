'use strict';

// Numbered terms & conditions of a quotation (termNo 1, 2, 3 ... in display order).

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('quotation_terms', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'quotations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      termNo: { type: Sequelize.INTEGER, allowNull: false },
      termText: { type: Sequelize.TEXT, allowNull: false },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('quotation_terms', ['quotationId', 'termNo'], {
      name: 'idx_quotation_terms_quotation',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('quotation_terms');
  },
};
