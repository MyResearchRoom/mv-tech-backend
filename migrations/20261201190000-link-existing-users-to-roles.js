'use strict';


const normalizeRoleName = (value) =>
  String(value).trim().replace(/[\s_]+/g, "_").toUpperCase();

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const { QueryTypes } = queryInterface.sequelize;

    const oldRoles = await queryInterface.sequelize.query(
      `SELECT DISTINCT role FROM users
       WHERE roleId IS NULL AND role IS NOT NULL AND TRIM(role) <> ''`,
      { type: QueryTypes.SELECT }
    );

    for (const { role } of oldRoles) {
      const name = normalizeRoleName(role);

      let [existing] = await queryInterface.sequelize.query(
        "SELECT id FROM roles WHERE name = :name LIMIT 1",
        { replacements: { name }, type: QueryTypes.SELECT }
      );

      if (!existing) {
        await queryInterface.bulkInsert("roles", [
          { name, createdAt: new Date(), updatedAt: new Date() },
        ]);
        [existing] = await queryInterface.sequelize.query(
          "SELECT id FROM roles WHERE name = :name LIMIT 1",
          { replacements: { name }, type: QueryTypes.SELECT }
        );
      }

      await queryInterface.sequelize.query(
        "UPDATE users SET roleId = :roleId WHERE roleId IS NULL AND role = :role",
        { replacements: { roleId: existing.id, role } }
      );
    }
  },

  async down() {
    // Nothing to undo safely: the roles may already be used by new employees.
  },
};
