'use strict';

// One project per tower holds every accepted quotation of that tower (floor-wise quotations).
// Sets each converted project's contract value to the total of its tower's accepted quotations.
// Projects whose tower has no accepted quotation keep their value.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      UPDATE projects p
      JOIN (
        SELECT towerId, ROUND(SUM(grandTotal), 2) AS total
        FROM quotations
        WHERE status = 'ACCEPTED' AND towerId IS NOT NULL
        GROUP BY towerId
      ) a ON a.towerId = p.sourceTowerId
      SET p.contractValue = a.total
      WHERE p.sourceTowerId IS NOT NULL
    `);
  },

  // Back to the value of the quotation each project was made from.
  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      UPDATE projects p
      JOIN quotations q ON q.id = p.sourceQuotationId
      SET p.contractValue = q.grandTotal
    `);
  },
};
