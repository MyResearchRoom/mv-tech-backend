'use strict';

// Quotations:
//  1. deliveryPeriodUnit / executionPeriodUnit get the YEARS option.
//  2. "Warranty starts from" comes from master_dropdown_values (typeCode WARRANTY_STARTS_FROM):
//     new column warrantyStartsFromId; warrantyStartsFrom becomes the copied option name
//     (was ENUM HANDOVER / TESTING_COMMISSIONING / SUPPLY). Existing rows are moved over.

const TYPE_CODE = 'WARRANTY_STARTS_FROM';

// old ENUM value -> seeded option name
const OLD_VALUES = {
  HANDOVER: 'Date of handover',
  TESTING_COMMISSIONING: 'Date of testing & commissioning',
  SUPPLY: 'Date of supply',
};

const OLD_UNITS = ['DAYS', 'WEEKS', 'MONTHS'];
const NEW_UNITS = [...OLD_UNITS, 'YEARS'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // 1. YEARS
      for (const column of ['deliveryPeriodUnit', 'executionPeriodUnit']) {
        await queryInterface.changeColumn(
          'quotations',
          column,
          { type: Sequelize.ENUM(...NEW_UNITS), allowNull: true },
          { transaction }
        );
      }

      // 2a. seed the options
      const existing = await queryInterface.sequelize.query(
        'SELECT name FROM master_dropdown_values WHERE typeCode = :typeCode',
        { replacements: { typeCode: TYPE_CODE }, type: Sequelize.QueryTypes.SELECT, transaction }
      );
      const existingNames = new Set(existing.map((row) => row.name.toLowerCase()));
      const now = new Date();
      const rows = Object.values(OLD_VALUES)
        .filter((name) => !existingNames.has(name.toLowerCase()))
        .map((name) => ({
          typeCode: TYPE_CODE,
          name,
          description: null,
          isSystem: false,
          createdBy: 0,
          createdAt: now,
          updatedAt: now,
        }));
      if (rows.length) await queryInterface.bulkInsert('master_dropdown_values', rows, { transaction });

      // 2b. id column + name column
      await queryInterface.addColumn(
        'quotations',
        'warrantyStartsFromId',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: 'master_dropdown_values', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
        },
        { transaction }
      );
      await queryInterface.changeColumn(
        'quotations',
        'warrantyStartsFrom',
        { type: Sequelize.STRING(150), allowNull: true },
        { transaction }
      );

      // 2c. old codes -> option id + name
      for (const [code, name] of Object.entries(OLD_VALUES)) {
        await queryInterface.sequelize.query(
          `UPDATE quotations q
             JOIN master_dropdown_values m ON m.typeCode = :typeCode AND m.name = :name
              SET q.warrantyStartsFromId = m.id, q.warrantyStartsFrom = m.name
            WHERE q.warrantyStartsFrom = :code`,
          { replacements: { typeCode: TYPE_CODE, name, code }, transaction }
        );
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // names -> old codes; anything else is cleared
      const caseSql = Object.entries(OLD_VALUES)
        .map(([code, name]) => `WHEN ${queryInterface.sequelize.escape(name)} THEN '${code}'`)
        .join(' ');
      await queryInterface.sequelize.query(
        `UPDATE quotations SET warrantyStartsFrom = CASE warrantyStartsFrom ${caseSql} ELSE NULL END`,
        { transaction }
      );
      await queryInterface.changeColumn(
        'quotations',
        'warrantyStartsFrom',
        { type: Sequelize.ENUM(...Object.keys(OLD_VALUES)), allowNull: true },
        { transaction }
      );
      await queryInterface.removeColumn('quotations', 'warrantyStartsFromId', { transaction });

      await queryInterface.sequelize.query(
        'DELETE FROM master_dropdown_values WHERE typeCode = :typeCode AND name IN (:names)',
        { replacements: { typeCode: TYPE_CODE, names: Object.values(OLD_VALUES) }, transaction }
      );

      // YEARS -> MONTHS (x12) before the option is removed
      for (const [valueColumn, unitColumn] of [
        ['deliveryPeriodValue', 'deliveryPeriodUnit'],
        ['executionPeriodValue', 'executionPeriodUnit'],
      ]) {
        await queryInterface.sequelize.query(
          `UPDATE quotations SET ${valueColumn} = ${valueColumn} * 12, ${unitColumn} = 'MONTHS'
            WHERE ${unitColumn} = 'YEARS'`,
          { transaction }
        );
        await queryInterface.changeColumn(
          'quotations',
          unitColumn,
          { type: Sequelize.ENUM(...OLD_UNITS), allowNull: true },
          { transaction }
        );
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
