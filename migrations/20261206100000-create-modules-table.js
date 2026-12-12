'use strict';


const MODULES = [
  { key: 'dashboard', name: 'Dashboard', path: '/dashboard', isAssignable: false },
  { key: 'prospects', name: 'Prospects', path: '/prospects', isAssignable: true },
  { key: 'clients', name: 'Clients', path: '/clients', isAssignable: true },
  { key: 'projects', name: 'Projects', path: '/projects', isAssignable: true },
  { key: 'design-drawings', name: 'Design & Drawings', path: '/design-drawings', isAssignable: true },
  { key: 'boq-estimation', name: 'BOQ & Estimation', path: '/boq-estimation', isAssignable: true },
  { key: 'quotations-po', name: 'Quotations & PO', path: '/quotations-po', isAssignable: true },
  { key: 'procurement', name: 'Procurement', path: '/procurement', isAssignable: true },
  { key: 'inventory-grn', name: 'Inventory & GRN', path: '/inventory-grn', isAssignable: true },
  { key: 'execution', name: 'Execution', path: '/execution', isAssignable: true },
  { key: 'finance-accounts', name: 'Finance & Accounts', path: '/finance-accounts', isAssignable: true },
  { key: 'approvals', name: 'Approvals', path: '/approvals', isAssignable: true },
  { key: 'reports', name: 'Reports', path: '/reports', isAssignable: true },
  { key: 'settings', name: 'Settings', path: '/settings', isAssignable: true },
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.createTable(
        'modules',
        {
          id: {
            type: Sequelize.INTEGER,
            primaryKey: true,
            autoIncrement: true,
            allowNull: false,
          },
          key: {
            type: Sequelize.STRING(50),
            allowNull: false,
            unique: true,
          },
          name: {
            type: Sequelize.STRING(100),
            allowNull: false,
          },
          path: {
            type: Sequelize.STRING(150),
            allowNull: true,
          },
          sortOrder: {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,
          },
          isAssignable: {
            type: Sequelize.BOOLEAN,
            allowNull: false,
            defaultValue: true,
          },
          active: {
            type: Sequelize.BOOLEAN,
            allowNull: false,
            defaultValue: true,
          },
          createdAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          updatedAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
        },
        { transaction }
      );

      const now = new Date();
      await queryInterface.bulkInsert(
        'modules',
        MODULES.map((module, index) => ({
          ...module,
          sortOrder: index + 1,
          active: true,
          createdAt: now,
          updatedAt: now,
        })),
        { transaction }
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('modules');
  },
};
