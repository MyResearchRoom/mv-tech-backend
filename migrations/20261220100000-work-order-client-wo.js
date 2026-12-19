'use strict';

// Work order = the client's installation work order, recorded against a confirmed sales order.
//   work_orders       + installationCompanyId (the company that installs; another company = transferred),
//                       clientWoNumber, clientWoDate, woReceivedOn, remarks.
//                       issuedToType / startDate / completionDate / workLocation may be empty
//                       (the internal team / contractor part is for later; old work orders keep their values).
//   work_order_items  + gstRate, gstAmount (installation GST of the line: amount × GST % / 100)
//   client_documents  + workOrderId (the client's WO document, one per work order)
//   master_dropdown_values: source and document type "Work Order" (system values)
// Existing work orders: installationCompanyId = their company.

const SOURCE = 'CLIENT_DOCUMENT_SOURCE';
const TYPE = 'CLIENT_DOCUMENT_TYPE';
const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });

const addMissing = async (queryInterface, table, columns) => {
  const existing = await queryInterface.describeTable(table);
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing[name]) await queryInterface.addColumn(table, name, definition);
  }
};
const removePresent = async (queryInterface, table, names) => {
  const existing = await queryInterface.describeTable(table);
  for (const name of names) {
    if (existing[name]) await queryInterface.removeColumn(table, name);
  }
};
const addIndexOnce = async (queryInterface, table, fields, options) => {
  const indexes = await queryInterface.showIndex(table);
  if (!indexes.some((index) => index.name === options.name)) await queryInterface.addIndex(table, fields, options);
};
const removeIndexIfPresent = async (queryInterface, table, name) => {
  const indexes = await queryInterface.showIndex(table);
  if (indexes.some((index) => index.name === name)) await queryInterface.removeIndex(table, name);
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const q = (sql, options) => queryInterface.sequelize.query(sql, options);

    /* work_orders */
    await q("ALTER TABLE `work_orders` MODIFY `issuedToType` ENUM('INTERNAL','INSTALLATION_CONTRACTOR') NULL");
    await q('ALTER TABLE `work_orders` MODIFY `startDate` DATE NULL');
    await q('ALTER TABLE `work_orders` MODIFY `completionDate` DATE NULL');
    await q('ALTER TABLE `work_orders` MODIFY `workLocation` VARCHAR(500) NULL');
    await addMissing(queryInterface, 'work_orders', {
      installationCompanyId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'companies', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      clientWoNumber: { type: Sequelize.STRING(100), allowNull: true },
      clientWoDate: { type: Sequelize.DATEONLY, allowNull: true },
      woReceivedOn: { type: Sequelize.DATEONLY, allowNull: true },
      remarks: { type: Sequelize.TEXT, allowNull: true },
    });
    await addIndexOnce(queryInterface, 'work_orders', ['installationCompanyId'], { name: 'idx_work_orders_installation_company' });
    await q('UPDATE `work_orders` SET installationCompanyId = companyId WHERE installationCompanyId IS NULL');

    /* work_order_items */
    await addMissing(queryInterface, 'work_order_items', {
      gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      gstAmount: money(Sequelize),
    });

    /* client_documents */
    await addMissing(queryInterface, 'client_documents', {
      workOrderId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'work_orders', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
    });
    await addIndexOnce(queryInterface, 'client_documents', ['workOrderId'], { name: 'uq_client_documents_work_order', unique: true });

    /* master values "Work Order" (source and document type) */
    const existing = await q('SELECT typeCode, name FROM master_dropdown_values WHERE typeCode IN (:codes) AND name = :name', {
      replacements: { codes: [SOURCE, TYPE], name: 'Work Order' },
      type: Sequelize.QueryTypes.SELECT,
    });
    const now = new Date();
    const rows = [
      { typeCode: SOURCE, name: 'Work Order', description: "Uploaded with the client's work order", isSystem: true },
      { typeCode: TYPE, name: 'Work Order', description: "Client's work order", isSystem: true },
    ]
      .filter((row) => !existing.some((found) => found.typeCode === row.typeCode))
      .map((row) => ({ ...row, createdBy: 0, createdAt: now, updatedAt: now }));
    if (rows.length) await queryInterface.bulkInsert('master_dropdown_values', rows);
    await q('UPDATE master_dropdown_values SET isSystem = 1 WHERE typeCode IN (:codes) AND name = :name', {
      replacements: { codes: [SOURCE, TYPE], name: 'Work Order' },
    });
  },

  async down(queryInterface) {
    await removeIndexIfPresent(queryInterface, 'client_documents', 'uq_client_documents_work_order');
    await removePresent(queryInterface, 'client_documents', ['workOrderId']);
    await removePresent(queryInterface, 'work_order_items', ['gstRate', 'gstAmount']);
    await removeIndexIfPresent(queryInterface, 'work_orders', 'idx_work_orders_installation_company');
    await removePresent(queryInterface, 'work_orders', ['installationCompanyId', 'clientWoNumber', 'clientWoDate', 'woReceivedOn', 'remarks']);
    // issuedToType / dates / workLocation stay nullable: client work orders have no value for them
  },
};
