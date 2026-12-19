'use strict';

// Prospect conversion: each legal entity (prospect_projects row) becomes a CLIENT and each of
// its towers with an accepted quotation becomes a PROJECT of that client.
//
// The old clients / projects tables assumed one prospect -> one client -> one project, so both
// are dropped and created again with the new columns. They must be empty: the migration stops
// if either table has rows, so no data is lost.
//
// clients  <- prospect_projects (all legal entity details), linked by sourceProspectProjectId
// projects <- prospect_towers + the tower's accepted quotation, linked by sourceTowerId / sourceQuotationId

const PROJECT_STATUSES = [
  'MOBILISATION', 'DESIGN', 'EXECUTION', 'TESTING_COMMISSIONING',
  'HANDOVER', 'COMPLETED', 'ON_HOLD', 'CANCELLED',
];

const fk = (table, onDelete = 'SET NULL') => ({
  references: { model: table, key: 'id' },
  onDelete,
  onUpdate: 'CASCADE',
});

const assertEmpty = async (queryInterface, tables) => {
  for (const table of tables) {
    const [rows] = await queryInterface.sequelize.query(`SELECT COUNT(*) AS n FROM \`${table}\``);
    if (Number(rows[0].n) > 0) {
      throw new Error(`Table ${table} has ${rows[0].n} row(s). It is only recreated when empty, so no data is lost.`);
    }
  }
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await assertEmpty(queryInterface, ['projects', 'clients']);

    await queryInterface.dropTable('projects');
    await queryInterface.dropTable('clients');

    await queryInterface.createTable('clients', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      clientCode: { type: Sequelize.STRING(30), allowNull: false, unique: true }, // CLT-2026-1
      companyId: { type: Sequelize.INTEGER, allowNull: true, ...fk('companies') },

      // copied from prospect_projects (the legal entity)
      name: { type: Sequelize.STRING(200), allowNull: false },
      entityCode: { type: Sequelize.STRING(30), allowNull: true },
      clientTypeId: { type: Sequelize.INTEGER, allowNull: true }, // PROJECT_TYPE master value
      clientType: { type: Sequelize.STRING(200), allowNull: true },
      contactPerson: { type: Sequelize.STRING(100), allowNull: true },
      mobile: { type: Sequelize.STRING(20), allowNull: true },
      email: { type: Sequelize.STRING(150), allowNull: true },
      website: { type: Sequelize.STRING(200), allowNull: true },
      gstin: { type: Sequelize.STRING(15), allowNull: true },
      pan: { type: Sequelize.STRING(10), allowNull: true },
      location: { type: Sequelize.STRING(200), allowNull: true },
      city: { type: Sequelize.STRING(80), allowNull: true },
      state: { type: Sequelize.STRING(80), allowNull: true },
      pinCode: { type: Sequelize.STRING(10), allowNull: true },
      country: { type: Sequelize.STRING(60), allowNull: true, defaultValue: 'India' },
      fireAuthority: { type: Sequelize.STRING(150), allowNull: true },
      fireRequirements: { type: Sequelize.TEXT, allowNull: true },
      description: { type: Sequelize.TEXT, allowNull: true },

      status: { type: Sequelize.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },

      // where it came from (NULL for clients added directly later)
      sourceProspectId: { type: Sequelize.INTEGER, allowNull: true, ...fk('prospects') },
      sourceProspectProjectId: { type: Sequelize.INTEGER, allowNull: true, unique: true, ...fk('prospect_projects') },

      createdBy: { type: Sequelize.INTEGER, allowNull: true, ...fk('users') },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('clients', ['companyId'], { name: 'idx_clients_company_id' });
    await queryInterface.addIndex('clients', ['status'], { name: 'idx_clients_status' });
    await queryInterface.addIndex('clients', ['sourceProspectId'], { name: 'idx_clients_source_prospect' });
    await queryInterface.addIndex('clients', ['gstin'], { name: 'idx_clients_gstin' });

    await queryInterface.createTable('projects', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      code: { type: Sequelize.STRING(30), allowNull: false, unique: true }, // PRJ-2026-1
      companyId: { type: Sequelize.INTEGER, allowNull: true, ...fk('companies') },
      clientId: { type: Sequelize.INTEGER, allowNull: false, ...fk('clients', 'CASCADE') },

      name: { type: Sequelize.STRING(320), allowNull: false }, // "<legal entity> - <tower>"
      location: { type: Sequelize.STRING(200), allowNull: true },
      projectType: { type: Sequelize.STRING(200), allowNull: true },
      status: { type: Sequelize.ENUM(...PROJECT_STATUSES), allowNull: false, defaultValue: 'MOBILISATION' },
      startDate: { type: Sequelize.DATEONLY, allowNull: true }, // conversion date
      dueDate: { type: Sequelize.DATEONLY, allowNull: true }, // startDate + quotation delivery period
      projectManager: { type: Sequelize.STRING(100), allowNull: true }, // legal entity contact person
      contractValue: { type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 }, // quotation grandTotal
      description: { type: Sequelize.TEXT, allowNull: true },
      floors: { type: Sequelize.INTEGER, allowNull: true },

      // where it came from (NULL for projects added directly later)
      sourceProspectId: { type: Sequelize.INTEGER, allowNull: true, ...fk('prospects') },
      sourceProspectProjectId: { type: Sequelize.INTEGER, allowNull: true, ...fk('prospect_projects') },
      sourceTowerId: { type: Sequelize.INTEGER, allowNull: true, unique: true, ...fk('prospect_towers') },
      sourceQuotationId: { type: Sequelize.INTEGER, allowNull: true, ...fk('quotations') },

      createdBy: { type: Sequelize.INTEGER, allowNull: true, ...fk('users') },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('projects', ['companyId'], { name: 'idx_projects_company_id' });
    await queryInterface.addIndex('projects', ['clientId'], { name: 'idx_projects_client' });
    await queryInterface.addIndex('projects', ['status'], { name: 'idx_projects_status' });
    await queryInterface.addIndex('projects', ['sourceProspectId'], { name: 'idx_projects_source_prospect' });
  },

  // Back to the old tables, built by their original migrations.
  async down(queryInterface, Sequelize) {
    await assertEmpty(queryInterface, ['projects', 'clients']);

    await queryInterface.dropTable('projects');
    await queryInterface.dropTable('clients');

    await require('./20261119150700-create-clients-table').up(queryInterface, Sequelize);
    await require('./20261119150800-create-projects-table').up(queryInterface, Sequelize);

    // companyId, as 20261120140000-add-company-id-to-prospects-clients-projects added it
    for (const table of ['clients', 'projects']) {
      await queryInterface.addColumn(table, 'companyId', { type: Sequelize.INTEGER, allowNull: true });
      await queryInterface.addIndex(table, ['companyId'], { name: `idx_${table}_company_id` });
      await queryInterface.addConstraint(table, {
        fields: ['companyId'],
        type: 'foreign key',
        name: `fk_${table}_company_id`,
        references: { table: 'companies', field: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      });
    }
  },
};
