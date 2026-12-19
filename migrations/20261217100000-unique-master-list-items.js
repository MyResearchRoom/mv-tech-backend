'use strict';

const { masterListKey } = require('../utils/masterListKey');

// Makes master list items unique by product name + brand + model number (utils/masterListKey.js).
//   itemKey        unique key of the item; NULL on a hidden duplicate
//   duplicateOfId  set on a duplicate: the item that is kept
// Duplicates are not deleted or merged: saved estimations, quotations and purchases that use them
// stay exactly as they are. They are only left out of the Item Master list and the item pickers.
// Kept item: the one used in purchase / stock records, else the most used one, else the oldest.
module.exports = {
  async up(queryInterface, Sequelize) {
    const select = (sql) => queryInterface.sequelize.query(sql, { type: Sequelize.QueryTypes.SELECT });

    const table = await queryInterface.describeTable('master_list');
    if (!table.itemKey) {
      await queryInterface.addColumn('master_list', 'itemKey', { type: Sequelize.STRING(64), allowNull: true });
    }
    if (!table.duplicateOfId) {
      await queryInterface.addColumn('master_list', 'duplicateOfId', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'master_list', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      });
    }

    // every table that refers to a master list item (photos don't count as use)
    const references = await select(
      `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName
         FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME = 'master_list'
          AND TABLE_NAME NOT IN ('master_list', 'master_list_photos')
       UNION
       SELECT TABLE_NAME, COLUMN_NAME
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'masterListId' AND TABLE_NAME <> 'master_list_photos'`
    );
    const stockUse = new Map();
    const totalUse = new Map();
    for (const { tableName, columnName } of references) {
      const rows = await select(
        `SELECT \`${columnName}\` AS id, COUNT(*) AS n FROM \`${tableName}\`
          WHERE \`${columnName}\` IS NOT NULL GROUP BY \`${columnName}\``
      );
      rows.forEach(({ id, n }) => {
        totalUse.set(id, (totalUse.get(id) || 0) + Number(n));
        // purchase and stock tables use item_id
        if (columnName === 'item_id') stockUse.set(id, (stockUse.get(id) || 0) + Number(n));
      });
    }

    const groups = new Map();
    const items = await select('SELECT id, productName, brand, modelNumber FROM master_list ORDER BY id');
    items.forEach((item) => {
      const key = masterListKey(item);
      groups.set(key, [...(groups.get(key) || []), item.id]);
    });

    for (const [itemKey, ids] of groups) {
      const [keepId, ...duplicateIds] = [...ids].sort(
        (a, b) =>
          (stockUse.get(b) || 0) - (stockUse.get(a) || 0) ||
          (totalUse.get(b) || 0) - (totalUse.get(a) || 0) ||
          a - b
      );
      await queryInterface.bulkUpdate('master_list', { itemKey, duplicateOfId: null }, { id: keepId });
      if (duplicateIds.length) {
        await queryInterface.bulkUpdate('master_list', { itemKey: null, duplicateOfId: keepId }, { id: duplicateIds });
      }
    }

    const indexes = await queryInterface.showIndex('master_list');
    if (!indexes.some((index) => index.name === 'uq_master_list_item_key')) {
      await queryInterface.addIndex('master_list', ['itemKey'], { unique: true, name: 'uq_master_list_item_key' });
    }
  },

  // The hidden duplicates show again.
  async down(queryInterface) {
    await queryInterface.removeColumn('master_list', 'duplicateOfId');
    await queryInterface.removeIndex('master_list', 'uq_master_list_item_key');
    await queryInterface.removeColumn('master_list', 'itemKey');
  },
};
