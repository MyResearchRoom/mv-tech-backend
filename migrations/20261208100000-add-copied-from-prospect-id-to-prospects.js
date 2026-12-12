'use strict';

// prospects.copiedFromProspectId: the original prospect (same builder) this prospect's
// basic / builder details were copied from. NULL = an original prospect.
// It always points at an original (never at another copy), so
//   originals of a company:  WHERE copiedFromProspectId IS NULL
//   all prospects of a builder:  WHERE id = :originalId OR copiedFromProspectId = :originalId
// An original that has copies can't be deleted (checked in the delete API; RESTRICT here too).

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('prospects');

    if (!table.copiedFromProspectId) {
      await queryInterface.addColumn('prospects', 'copiedFromProspectId', {
        type: Sequelize.INTEGER,
        allowNull: true,
        defaultValue: null,
        references: { model: 'prospects', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      });
      await queryInterface.addIndex('prospects', ['copiedFromProspectId'], {
        name: 'idx_prospects_copied_from_prospect',
      });
    }
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable('prospects');
    if (!table.copiedFromProspectId) return;

    const foreignKeys = await queryInterface.getForeignKeyReferencesForTable('prospects');
    for (const fk of foreignKeys) {
      if (fk.columnName === 'copiedFromProspectId' && fk.constraintName) {
        await queryInterface.removeConstraint('prospects', fk.constraintName);
      }
    }
    const indexes = await queryInterface.showIndex('prospects');
    if (indexes.some((index) => index.name === 'idx_prospects_copied_from_prospect')) {
      await queryInterface.removeIndex('prospects', 'idx_prospects_copied_from_prospect');
    }
    await queryInterface.removeColumn('prospects', 'copiedFromProspectId');
  },
};
