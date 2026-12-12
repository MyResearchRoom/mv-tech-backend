'use strict';

// Payment milestones of a quotation. The percents of one quotation add up to 100;
// amount = quotations.grandTotal x percent / 100 (calculated by the backend).

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('quotation_payment_terms', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'quotations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      milestoneName: { type: Sequelize.STRING(255), allowNull: false },
      percent: { type: Sequelize.DECIMAL(5, 2), allowNull: false },
      amount: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('quotation_payment_terms', ['quotationId', 'sortOrder'], {
      name: 'idx_quotation_payment_terms_quotation',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('quotation_payment_terms');
  },
};
