'use strict';

const TYPE_CODE = 'FIRE_AUTHORITY';
const TABLES = ['prospect_projects', 'clients'];
const MAX_NAME_LENGTH = 150; // master_dropdown_values.name

const fkName = (table) => `fk_${table}_fireAuthorityId_master`;

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      // 1. seed options from the text already saved
      const used = [];
      for (const table of TABLES) {
        const rows = await queryInterface.sequelize.query(
          `SELECT DISTINCT TRIM(fireAuthority) AS name FROM \`${table}\`
            WHERE fireAuthority IS NOT NULL AND TRIM(fireAuthority) <> ''`,
          { type: Sequelize.QueryTypes.SELECT, transaction }
        );
        used.push(...rows.map((row) => row.name.slice(0, MAX_NAME_LENGTH)));
      }

      const existing = await queryInterface.sequelize.query(
        'SELECT name FROM master_dropdown_values WHERE typeCode = :typeCode',
        { replacements: { typeCode: TYPE_CODE }, type: Sequelize.QueryTypes.SELECT, transaction }
      );
      const known = new Set(existing.map((row) => row.name.toLowerCase()));
      const now = new Date();
      const newRows = [];
      for (const name of used) {
        if (known.has(name.toLowerCase())) continue;
        known.add(name.toLowerCase());
        newRows.push({
          typeCode: TYPE_CODE,
          name,
          description: null,
          isSystem: false,
          createdBy: 0,
          createdAt: now,
          updatedAt: now,
        });
      }
      if (newRows.length) {
        await queryInterface.bulkInsert('master_dropdown_values', newRows, { transaction });
      }

      for (const table of TABLES) {
        // 2. id column, right after the text column
        await queryInterface.addColumn(
          table,
          'fireAuthorityId',
          { type: Sequelize.INTEGER, allowNull: true, after: 'fireAuthority' },
          { transaction }
        );
        await queryInterface.addConstraint(table, {
          fields: ['fireAuthorityId'],
          type: 'foreign key',
          name: fkName(table),
          references: { table: 'master_dropdown_values', field: 'id' },
          onDelete: 'SET NULL',
          onUpdate: 'CASCADE',
          transaction,
        });

        // 3. text -> option id (+ the option's exact name)
        await queryInterface.sequelize.query(
          `UPDATE \`${table}\` t
             JOIN master_dropdown_values m
               ON m.typeCode = :typeCode AND m.name = LEFT(TRIM(t.fireAuthority), :maxLength)
              SET t.fireAuthorityId = m.id, t.fireAuthority = m.name
            WHERE t.fireAuthority IS NOT NULL AND TRIM(t.fireAuthority) <> ''`,
          { replacements: { typeCode: TYPE_CODE, maxLength: MAX_NAME_LENGTH }, transaction }
        );
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  // The fireAuthority text columns keep the names, so nothing saved is lost.
  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      for (const table of TABLES) {
        await queryInterface.removeConstraint(table, fkName(table), { transaction });
        await queryInterface.removeColumn(table, 'fireAuthorityId', { transaction });
      }
      await queryInterface.sequelize.query(
        'DELETE FROM master_dropdown_values WHERE typeCode = :typeCode',
        { replacements: { typeCode: TYPE_CODE }, transaction }
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
