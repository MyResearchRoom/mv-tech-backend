'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const constraints = await queryInterface.showConstraint(
      'stock_reservations',
      'fk_sr_source_grn'
    );
    const existing = constraints.find(
      (constraint) => constraint.constraintName === 'fk_sr_source_grn'
    );
    if (existing) {
      if (existing.constraintType !== 'FOREIGN KEY') {
        throw new Error('Existing constraint "fk_sr_source_grn" is not a foreign key.');
      }
      return;
    }

    await queryInterface.addConstraint('stock_reservations', {
      fields: ['source_grn_id'],
      type: 'foreign key',
      name: 'fk_sr_source_grn',
      references: { table: 'grns', field: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeConstraint('stock_reservations', 'fk_sr_source_grn');
  },
};
