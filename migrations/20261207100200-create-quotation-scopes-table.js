'use strict';

// Scope inclusions / exclusions of a quotation.
// The option comes from master_dropdown_values (typeCode SCOPE_INCLUSION / SCOPE_EXCLUSION);
// its name is copied so the quotation does not change when the option is renamed or deleted.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('quotation_scopes', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'quotations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      scopeType: { type: Sequelize.ENUM('INCLUSION', 'EXCLUSION'), allowNull: false },
      masterDropdownId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'master_dropdown_values', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      name: { type: Sequelize.STRING(255), allowNull: false },
      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('quotation_scopes', ['quotationId', 'scopeType', 'masterDropdownId'], {
      unique: true,
      name: 'uq_quotation_scopes_option',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('quotation_scopes');
  },
};
