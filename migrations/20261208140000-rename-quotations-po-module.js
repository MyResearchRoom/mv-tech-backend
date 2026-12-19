'use strict';

// modules: "Quotations & PO" is renamed to "Quotations".
// Only the display name changes; key ('quotations-po') and path stay the same, because
// MODULE_KEYS, checkAccess() on routes, user_module_access and the frontend sidebar use them.

const MODULE_KEY = 'quotations-po';
const OLD_NAME = 'Quotations & PO';
const NEW_NAME = 'Quotations';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.bulkUpdate(
      'modules',
      { name: NEW_NAME, updatedAt: new Date() },
      { key: MODULE_KEY }
    );
  },

  async down(queryInterface) {
    await queryInterface.bulkUpdate(
      'modules',
      { name: OLD_NAME, updatedAt: new Date() },
      { key: MODULE_KEY }
    );
  },
};
