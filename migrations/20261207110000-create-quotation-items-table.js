'use strict';

// BOQ lines of one quotation revision. Copied from the reference estimation when the
// quotation is made; quantity, unit price and labour charge can then be changed on the
// quotation without touching the approved estimation. Each revision keeps its own lines.
// taxableAmount = quantity x unitPrice, gstAmount = taxableAmount x gstRate / 100,
// labourInstallationAmount = quantity x labourInstallationCharge (ITEM rows only),
// totalPrice = taxableAmount + gstAmount + labourInstallationAmount (calculated by the backend).

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const money = () => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

    await queryInterface.createTable('quotation_items', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'quotations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      // the estimation line it was copied from (no FK: the estimation may change later)
      estimationItemId: { type: Sequelize.INTEGER, allowNull: true },
      lineType: { type: Sequelize.ENUM('ITEM', 'OTHER_CHARGE'), allowNull: false },
      masterListId: { type: Sequelize.INTEGER, allowNull: true },

      itemCode: { type: Sequelize.STRING(50), allowNull: true },
      name: { type: Sequelize.STRING(255), allowNull: false },
      brand: { type: Sequelize.STRING(150), allowNull: true },
      modelNumber: { type: Sequelize.STRING(100), allowNull: true },
      hsnCode: { type: Sequelize.STRING(20), allowNull: true },
      unit: { type: Sequelize.STRING(50), allowNull: true },

      quantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      unitPrice: money(),
      gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      taxableAmount: money(),
      gstAmount: money(),
      labourInstallationCharge: money(),
      labourInstallationAmount: money(),
      totalPrice: money(),

      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('quotation_items', ['quotationId', 'sortOrder'], {
      name: 'idx_quotation_items_quotation',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('quotation_items');
  },
};
