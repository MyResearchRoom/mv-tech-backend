'use strict';

// Quotations for selected floors of a tower.
//
//  1. quotation_floors: the floors one quotation revision covers (floor label copied so old
//     revisions still read correctly after the tower layout changes). A quotation with no rows
//     (made before this change) covers every floor of its tower.
//  2. A tower can now have several quotations, each for its own floors (a floor can be in only
//     one open or accepted quotation), so it can also become several projects: one per accepted
//     quotation. projects.sourceTowerId is no longer unique; projects.sourceQuotationId is.

const findIndexes = async (queryInterface, table, column) => {
  const [rows] = await queryInterface.sequelize.query(`SHOW INDEX FROM \`${table}\` WHERE Column_name = :column`, {
    replacements: { column },
  });
  return rows;
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. quotation_floors
    await queryInterface.createTable('quotation_floors', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      quotationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'quotations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      // NULL once the floor is deleted from the tower; floorLabel keeps its name
      floorId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'prospect_tower_floors', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      floorLabel: { type: Sequelize.STRING(20), allowNull: false },
      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('quotation_floors', ['quotationId', 'floorId'], {
      unique: true,
      name: 'uq_quotation_floors_quotation_floor',
    });
    await queryInterface.addIndex('quotation_floors', ['floorId'], { name: 'idx_quotation_floors_floor' });

    // 2. projects: several per tower, one per accepted quotation
    const [duplicates] = await queryInterface.sequelize.query(
      `SELECT sourceQuotationId, COUNT(*) AS n FROM projects
        WHERE sourceQuotationId IS NOT NULL GROUP BY sourceQuotationId HAVING n > 1`
    );
    if (duplicates.length) {
      throw new Error(
        `Quotation(s) ${duplicates.map((row) => row.sourceQuotationId).join(', ')} became more than one project. Fix them first.`
      );
    }

    // the FK on sourceTowerId needs an index: add a plain one before the unique one is dropped
    await queryInterface.addIndex('projects', ['sourceTowerId'], { name: 'idx_projects_source_tower' });
    for (const index of await findIndexes(queryInterface, 'projects', 'sourceTowerId')) {
      if (Number(index.Non_unique) === 0 && index.Key_name !== 'PRIMARY') {
        await queryInterface.removeIndex('projects', index.Key_name);
      }
    }
    await queryInterface.addIndex('projects', ['sourceQuotationId'], {
      unique: true,
      name: 'uq_projects_source_quotation',
    });
  },

  async down(queryInterface) {
    const [duplicates] = await queryInterface.sequelize.query(
      `SELECT sourceTowerId, COUNT(*) AS n FROM projects
        WHERE sourceTowerId IS NOT NULL GROUP BY sourceTowerId HAVING n > 1`
    );
    if (duplicates.length) {
      throw new Error(
        `Tower(s) ${duplicates.map((row) => row.sourceTowerId).join(', ')} have more than one project; ` +
          'projects.sourceTowerId can only be made unique again once each tower has one project.'
      );
    }

    await queryInterface.removeIndex('projects', 'uq_projects_source_quotation');
    await queryInterface.addIndex('projects', ['sourceTowerId'], { unique: true, name: 'sourceTowerId' });
    await queryInterface.removeIndex('projects', 'idx_projects_source_tower');

    await queryInterface.dropTable('quotation_floors');
  },
};
