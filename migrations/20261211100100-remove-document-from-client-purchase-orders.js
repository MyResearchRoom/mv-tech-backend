'use strict';

// The client's PO document now lives in client_documents (purchaseOrderId), copied there by
// 20261211100000-create-client-documents. These columns are no longer used.

const COLUMNS = ['document', 'documentName', 'documentContentType'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // stop if a PO file was not copied (nothing is removed then)
    const [missing] = await queryInterface.sequelize.query(
      `SELECT COUNT(*) AS count
         FROM client_purchase_orders po
         LEFT JOIN client_documents d ON d.purchaseOrderId = po.id
        WHERE po.document IS NOT NULL AND d.id IS NULL`,
      { type: Sequelize.QueryTypes.SELECT }
    );
    if (Number(missing.count) > 0) {
      throw new Error(`${missing.count} purchase order document(s) are not in client_documents; run the previous migration first.`);
    }
    for (const column of COLUMNS) {
      await queryInterface.removeColumn('client_purchase_orders', column);
    }
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.addColumn('client_purchase_orders', 'documentName', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('client_purchase_orders', 'documentContentType', { type: Sequelize.STRING(100), allowNull: true });
    await queryInterface.addColumn('client_purchase_orders', 'document', { type: Sequelize.BLOB('long'), allowNull: true });
    // put each PO's file back
    await queryInterface.sequelize.query(
      `UPDATE client_purchase_orders po
         JOIN client_documents d ON d.purchaseOrderId = po.id
          SET po.document = d.file, po.documentName = d.fileName, po.documentContentType = d.contentType`
    );
  },
};
