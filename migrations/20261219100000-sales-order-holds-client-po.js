'use strict';

// The sales order now holds the client's purchase order itself (no separate PO record is created).
//   sales_orders       + clientPoNumber, clientPoDate, receivedOn, deliveryLocation, quotationSource,
//                        quotationTotal; purchaseOrderId may be empty
//   sales_order_items  + quotationItemId / estimationItemId / directQuotationItemId (the quotation line),
//                        name, brand, modelNumber, quotedQuantity
//   client_documents   + salesOrderId (the client's PO document of a sales order)
// Existing sales orders: their PO's details, quotation links, quoted quantities, labour & installation
// (rate, GST %, amounts for the ordered quantity) and PO document are copied onto them.
// The client_purchase_orders tables are kept for now (work orders still read the old link).

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
const LIVE = "('DRAFT','CONFIRMED','COMPLETED')";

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
    const q = (sql) => queryInterface.sequelize.query(sql);

    // keeps the foreign key; only the NULL rule changes
    await q('ALTER TABLE `sales_orders` MODIFY `purchaseOrderId` INT NULL');
    await addMissing(queryInterface, 'sales_orders', {
      clientPoNumber: { type: Sequelize.STRING(100), allowNull: true },
      clientPoDate: { type: Sequelize.DATEONLY, allowNull: true },
      receivedOn: { type: Sequelize.DATEONLY, allowNull: true },
      deliveryLocation: { type: Sequelize.STRING(500), allowNull: true },
      quotationSource: { type: Sequelize.ENUM('PROJECT', 'DIRECT'), allowNull: false, defaultValue: 'PROJECT' },
      quotationTotal: money(Sequelize),
    });
    await addIndexOnce(queryInterface, 'sales_orders', ['clientId', 'clientPoNumber'], { name: 'idx_sales_orders_client_po_number' });
    await addIndexOnce(queryInterface, 'sales_orders', ['quotationId'], { name: 'idx_sales_orders_quotation' });
    await addIndexOnce(queryInterface, 'sales_orders', ['directQuotationId'], { name: 'idx_sales_orders_direct_quotation' });

    await addMissing(queryInterface, 'sales_order_items', {
      quotationItemId: { type: Sequelize.INTEGER, allowNull: true },
      estimationItemId: { type: Sequelize.INTEGER, allowNull: true },
      directQuotationItemId: { type: Sequelize.INTEGER, allowNull: true },
      name: { type: Sequelize.STRING(255), allowNull: true },
      brand: { type: Sequelize.STRING(150), allowNull: true },
      modelNumber: { type: Sequelize.STRING(100), allowNull: true },
      quotedQuantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    });
    // the labour & installation columns of 20261218100000 (in case it was skipped)
    await addMissing(queryInterface, 'sales_order_items', {
      labourRate: money(Sequelize),
      labourGstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      labourAmount: money(Sequelize),
      labourGstAmount: money(Sequelize),
    });
    await addMissing(queryInterface, 'sales_orders', { labourSubTotal: money(Sequelize), labourGstTotal: money(Sequelize) });

    await addMissing(queryInterface, 'client_documents', {
      salesOrderId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'sales_orders', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
    });
    await addIndexOnce(queryInterface, 'client_documents', ['salesOrderId'], { name: 'uq_client_documents_sales_order', unique: true });

    /* ---------- copy the PO data onto the sales orders ---------- */
    await q(
      'UPDATE `sales_orders` so JOIN `client_purchase_orders` po ON po.id = so.purchaseOrderId ' +
        'SET so.clientPoNumber = po.clientPoNumber, so.clientPoDate = po.clientPoDate, so.receivedOn = po.receivedOn, ' +
        'so.deliveryLocation = po.deliveryLocation, so.quotationSource = po.quotationSource, so.quotationTotal = po.quotationTotal ' +
        'WHERE so.clientPoDate IS NULL'
    );
    await q(
      'UPDATE `sales_order_items` soi JOIN `client_purchase_order_items` poi ON poi.id = soi.purchaseOrderItemId ' +
        'SET soi.quotationItemId = poi.quotationItemId, soi.estimationItemId = poi.estimationItemId, ' +
        'soi.directQuotationItemId = poi.directQuotationItemId, soi.name = poi.name, soi.brand = poi.brand, ' +
        'soi.modelNumber = poi.modelNumber, soi.quotedQuantity = poi.quotedQuantity ' +
        "WHERE soi.lineType IN ('ITEM', 'OTHER_CHARGE')"
    );
    // labour & installation for the ordered quantity, kept on the material line (reference for the work order)
    await q(
      'UPDATE `sales_order_items` soi JOIN `client_purchase_order_items` poi ON poi.id = soi.purchaseOrderItemId ' +
        'SET soi.labourRate = poi.labourInstallationCharge, soi.labourGstRate = poi.labourInstallationGstPercent, ' +
        'soi.labourAmount = poi.labourInstallationAmount, soi.labourGstAmount = poi.labourInstallationGstAmount ' +
        "WHERE soi.lineType = 'ITEM' AND soi.labourRate = 0"
    );
    await q(
      'UPDATE `sales_orders` so JOIN (SELECT salesOrderId, SUM(labourAmount) AS la, SUM(labourGstAmount) AS lg ' +
        "FROM `sales_order_items` WHERE lineType = 'ITEM' GROUP BY salesOrderId) t ON t.salesOrderId = so.id " +
        'SET so.labourSubTotal = t.la, so.labourGstTotal = t.lg WHERE so.labourSubTotal = 0'
    );
    // the PO document belongs to the PO's live sales order
    await q(
      'UPDATE `client_documents` cd JOIN `sales_orders` so ON so.purchaseOrderId = cd.purchaseOrderId ' +
        `AND so.status IN ${LIVE} SET cd.salesOrderId = so.id WHERE cd.salesOrderId IS NULL`
    );
  },

  async down(queryInterface) {
    await removeIndexIfPresent(queryInterface, 'client_documents', 'uq_client_documents_sales_order');
    await removePresent(queryInterface, 'client_documents', ['salesOrderId']);
    await removePresent(queryInterface, 'sales_order_items', [
      'quotationItemId', 'estimationItemId', 'directQuotationItemId', 'name', 'brand', 'modelNumber', 'quotedQuantity',
    ]);
    await removeIndexIfPresent(queryInterface, 'sales_orders', 'idx_sales_orders_client_po_number');
    await removeIndexIfPresent(queryInterface, 'sales_orders', 'idx_sales_orders_quotation');
    await removeIndexIfPresent(queryInterface, 'sales_orders', 'idx_sales_orders_direct_quotation');
    await removePresent(queryInterface, 'sales_orders', [
      'clientPoNumber', 'clientPoDate', 'receivedOn', 'deliveryLocation', 'quotationSource', 'quotationTotal',
    ]);
    // purchaseOrderId stays nullable: sales orders made without a PO can't get one back
  },
};
