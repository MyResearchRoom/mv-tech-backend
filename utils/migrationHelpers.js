'use strict';

async function ensureIndexes(queryInterface, tableName, indexes, options = {}) {
  const existingIndexes = await queryInterface.showIndex(tableName, options);

  for (const index of indexes) {
    const existing = existingIndexes.find(
      (candidate) => String(candidate.name).toLowerCase() === index.name.toLowerCase()
    );

    if (existing) {
      const existingFields = existing.fields.map((field) =>
        String(field.attribute || field.name || field.columnName).toLowerCase()
      );
      const sameFields =
        existingFields.length === index.fields.length &&
        existingFields.every((field, position) => field === index.fields[position]);

      if (!sameFields || Boolean(existing.unique) !== Boolean(index.unique)) {
        throw new Error(`Existing index "${index.name}" on ${tableName} has a different definition.`);
      }
      continue;
    }

    await queryInterface.addIndex(tableName, index.fields, {
      ...options,
      name: index.name,
      unique: Boolean(index.unique),
    });
  }
}

module.exports = { ensureIndexes };
