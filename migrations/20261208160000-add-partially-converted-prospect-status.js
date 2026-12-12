'use strict';

// PARTIALLY_CONVERTED: some towers of the prospect are projects, others (no accepted quotation
// yet) can still be worked on and converted later. CONVERTED: every tower is a project.

const BASE_STATUSES = [
  'PROSPECT_CREATED',
  'DRAWINGS_RECEIVED',
  'DRAWINGS_UPLODED',
  'ESTIMATION_IN_PROGRESS',
  'ESTIMATION_COMPLETED',
  'BOQ_PREPARED',
  'BOQ_SHARED',
  'FEEDBACK_RECEIVED',
  'BOQ_APPROVED',
  'CONVERTED',
  'ON_HOLD',
  'STOPPED',
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('prospects', 'status', {
      type: Sequelize.ENUM(...BASE_STATUSES, 'PARTIALLY_CONVERTED'),
      allowNull: false,
      defaultValue: 'PROSPECT_CREATED',
    });

    // Prospects converted before this change became CONVERTED even when some towers were
    // skipped (no accepted quotation). Those can still be converted later, so reopen them.
    await queryInterface.sequelize.query(`
      UPDATE prospects p
         SET p.status = 'PARTIALLY_CONVERTED'
       WHERE p.status = 'CONVERTED'
         AND EXISTS (
           SELECT 1
             FROM prospect_projects pp
             JOIN prospect_towers t ON t.prospectProjectId = pp.id
             LEFT JOIN projects pr ON pr.sourceTowerId = t.id
            WHERE pp.prospectId = p.id
              AND pr.id IS NULL
         )
    `);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.bulkUpdate('prospects', { status: 'CONVERTED' }, { status: 'PARTIALLY_CONVERTED' });
    await queryInterface.changeColumn('prospects', 'status', {
      type: Sequelize.ENUM(...BASE_STATUSES),
      allowNull: false,
      defaultValue: 'PROSPECT_CREATED',
    });
  },
};
