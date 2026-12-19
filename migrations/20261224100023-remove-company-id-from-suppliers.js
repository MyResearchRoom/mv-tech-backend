'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('suppliers');
    if (!columns.company_id) return;

    const constraints = await queryInterface.sequelize.query(
      `SELECT CONSTRAINT_NAME AS constraintName
       FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'suppliers'
         AND COLUMN_NAME = 'company_id'
         AND REFERENCED_TABLE_NAME IS NOT NULL`,
      { type: Sequelize.QueryTypes.SELECT }
    );

    for (const { constraintName } of constraints) {
      await queryInterface.removeConstraint('suppliers', constraintName);
    }

    const indexes = await queryInterface.showIndex('suppliers');
    for (const index of indexes) {
      const fields = (index.fields || []).map((field) =>
        String(field.attribute || field.name || field.columnName).toLowerCase()
      );
      if (fields.includes('company_id')) {
        await queryInterface.removeIndex('suppliers', index.name);
      }
    }

    await queryInterface.removeColumn('suppliers', 'company_id');
  },

  async down(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('suppliers');
    if (columns.company_id) return;

    await queryInterface.addColumn('suppliers', 'company_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await queryInterface.addIndex('suppliers', ['company_id'], {
      name: 'idx_suppliers_company',
    });
    await queryInterface.addConstraint('suppliers', {
      fields: ['company_id'],
      type: 'foreign key',
      name: 'fk_suppliers_company_id',
      references: { table: 'companies', field: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
  },
};
