'use strict';

// Activity Timeline: who did it (performedBy) and structured details (metadata: related ids, codes).
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("activity_log", "performedBy", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: "users", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
      after: "details",
    });
    await queryInterface.addColumn("activity_log", "metadata", {
      type: Sequelize.JSON,
      allowNull: true,
      after: "performedBy",
    });
    // timeline reads: one entity, newest first
    await queryInterface.addIndex("activity_log", ["entityType", "entityId", "createdAt"], {
      name: "activity_log_entity_created_at",
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("activity_log", "activity_log_entity_created_at");
    await queryInterface.removeColumn("activity_log", "metadata");
    await queryInterface.removeColumn("activity_log", "performedBy");
  },
};
