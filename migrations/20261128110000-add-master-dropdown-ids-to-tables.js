'use strict';

// Adds <column>Id columns that point to master_dropdown_values.
// Each new column is placed right AFTER its existing text column in the DB.
// The old text columns are kept until data is migrated to the new IDs.
// Format: { newColumn: existingTextColumn }
const COLUMNS = {
  prospects: {
    prospectTypeId: 'prospectType',
    builderProjectTypeId: 'builderProjectType',
  },
  prospect_projects: {
    projectTypeId: 'projectType',
    projectStatusId: 'projectStatus',
  },
  prospect_towers: {
    occupancyId: 'occupancy',
    statusId: 'status',
  },
  inventory_items: {
    itemCompanyId: 'company',
    categoryId: 'category',
    itemGroupId: 'itemGroup',
    itemTypeId: 'itemType',
    unitId: 'unit',
  },
  companies: {
    companyTypeId: 'companyType',
  },
  companyGstRegistrations: {
    gstRegistrationTypeId: 'gstRegistrationType',
    defaultGstConfigurationId: 'defaultGstConfiguration',
  },
};

const fkName = (table, column) => `fk_${table}_${column}_master`;

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      for (const [table, columns] of Object.entries(COLUMNS)) {
        for (const [column, afterColumn] of Object.entries(columns)) {
          await queryInterface.addColumn(
            table,
            column,
            { type: Sequelize.INTEGER, allowNull: true, after: afterColumn },
            { transaction }
          );

          await queryInterface.addConstraint(table, {
            fields: [column],
            type: 'foreign key',
            name: fkName(table, column),
            references: { table: 'master_dropdown_values', field: 'id' },
            onDelete: 'SET NULL',
            onUpdate: 'CASCADE',
            transaction,
          });
        }
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      for (const [table, columns] of Object.entries(COLUMNS)) {
        for (const column of Object.keys(columns)) {
          await queryInterface.removeConstraint(table, fkName(table, column), { transaction });
          await queryInterface.removeColumn(table, column, { transaction });
        }
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
