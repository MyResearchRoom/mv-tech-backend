'use strict';

const { ensureIndexes } = require('../utils/migrationHelpers');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'document_sequences',
      {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        company_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'companies', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        doc_type: { type: Sequelize.STRING(20), allowNull: false },
        financial_year: { type: Sequelize.STRING(10), allowNull: false },
        last_number: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        created_at: { type: Sequelize.DATE, allowNull: false },
        updated_at: { type: Sequelize.DATE, allowNull: false },
      },
      { engine: 'InnoDB' }
    );

    await ensureIndexes(queryInterface, 'document_sequences', [
      { fields: ['company_id'], name: 'idx_doc_seq_company' },
      {
        fields: ['company_id', 'doc_type', 'financial_year'],
        unique: true,
        name: 'uq_doc_seq_company_type_fy',
      },
    ]);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('document_sequences');
  },
};
