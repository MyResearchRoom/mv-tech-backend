'use strict';

// Clients come from two places:
//   PROSPECT  converted from a prospect (sourceProspectId / sourceProspectProjectId set)
//   DIRECT    added from the "Create quotation" form for a new client (no prospect)
// stateCode (GST state code, e.g. 27) decides CGST + SGST vs IGST on direct quotations.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const table = await queryInterface.describeTable('clients');

      if (!table.source) {
        await queryInterface.addColumn(
          'clients',
          'source',
          {
            type: Sequelize.ENUM('PROSPECT', 'DIRECT'),
            allowNull: false,
            defaultValue: 'PROSPECT',
            after: 'status',
          },
          { transaction }
        );
      }
      if (!table.legalName) {
        await queryInterface.addColumn(
          'clients',
          'legalName',
          { type: Sequelize.STRING(200), allowNull: true, after: 'name' },
          { transaction }
        );
      }
      if (!table.stateCode) {
        await queryInterface.addColumn(
          'clients',
          'stateCode',
          { type: Sequelize.STRING(2), allowNull: true, after: 'state' },
          { transaction }
        );
      }
      if (!table.billingAddress) {
        await queryInterface.addColumn(
          'clients',
          'billingAddress',
          { type: Sequelize.TEXT, allowNull: true, after: 'location' },
          { transaction }
        );
      }

      // from the GSTIN fetch on the direct quotation form (Active / Cancelled ..., Regular / Composition ...)
      if (!table.gstStatus) {
        await queryInterface.addColumn(
          'clients',
          'gstStatus',
          { type: Sequelize.STRING(50), allowNull: true, after: 'gstin' },
          { transaction }
        );
      }
      if (!table.taxpayerType) {
        await queryInterface.addColumn(
          'clients',
          'taxpayerType',
          { type: Sequelize.STRING(50), allowNull: true, after: 'gstStatus' },
          { transaction }
        );
      }

      // every existing client was converted from a prospect
      await queryInterface.sequelize.query(
        `UPDATE clients SET source = 'PROSPECT' WHERE source IS NULL OR source = ''`,
        { transaction }
      );
      // state code from the GSTIN's first two digits
      await queryInterface.sequelize.query(
        `UPDATE clients SET stateCode = LEFT(gstin, 2)
          WHERE stateCode IS NULL AND gstin REGEXP '^[0-9]{2}'`,
        { transaction }
      );

      await queryInterface.addIndex('clients', ['companyId', 'source'], {
        name: 'idx_clients_company_source',
        transaction,
      });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.removeIndex('clients', 'idx_clients_company_source', { transaction });
      await queryInterface.removeColumn('clients', 'taxpayerType', { transaction });
      await queryInterface.removeColumn('clients', 'gstStatus', { transaction });
      await queryInterface.removeColumn('clients', 'billingAddress', { transaction });
      await queryInterface.removeColumn('clients', 'stateCode', { transaction });
      await queryInterface.removeColumn('clients', 'legalName', { transaction });
      await queryInterface.removeColumn('clients', 'source', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
