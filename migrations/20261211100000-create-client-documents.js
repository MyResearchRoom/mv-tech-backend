'use strict';


const SOURCE = 'CLIENT_DOCUMENT_SOURCE';
const TYPE = 'CLIENT_DOCUMENT_TYPE';

const SEED = [
  { typeCode: SOURCE, name: 'Manual Upload', description: 'Uploaded from the client Documents tab', isSystem: true },
  { typeCode: SOURCE, name: 'Purchase Order', description: "Uploaded with the client's purchase order", isSystem: true },
  { typeCode: SOURCE, name: 'Site Visit', description: 'Collected at the site', isSystem: false },
  { typeCode: TYPE, name: 'Purchase Order', description: "Client's purchase order", isSystem: true },
  { typeCode: TYPE, name: 'Other', description: 'Any other document', isSystem: false },
];

const masterFk = (Sequelize, allowNull) => ({
  type: Sequelize.INTEGER,
  allowNull,
  references: { model: 'master_dropdown_values', key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: 'RESTRICT', 
});

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      /* 1. master dropdown values (skip names that already exist) */
      const existing = await queryInterface.sequelize.query(
        'SELECT typeCode, name FROM master_dropdown_values WHERE typeCode IN (:codes)',
        { replacements: { codes: [SOURCE, TYPE] }, type: Sequelize.QueryTypes.SELECT, transaction }
      );
      const known = new Set(existing.map((row) => `${row.typeCode}|${row.name.toLowerCase()}`));
      const now = new Date();
      const rows = SEED.filter((row) => !known.has(`${row.typeCode}|${row.name.toLowerCase()}`)).map((row) => ({
        ...row,
        createdBy: 0,
        createdAt: now,
        updatedAt: now,
      }));
      if (rows.length) await queryInterface.bulkInsert('master_dropdown_values', rows, { transaction });
      // values that already existed and are used by the code must be system values too
      await queryInterface.sequelize.query(
        `UPDATE master_dropdown_values SET isSystem = 1
          WHERE (typeCode = :source AND name IN ('Manual Upload', 'Purchase Order'))
             OR (typeCode = :type AND name = 'Purchase Order')`,
        { replacements: { source: SOURCE, type: TYPE }, transaction }
      );

      /* 2. client_documents */
      await queryInterface.createTable(
        'client_documents',
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
          companyId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'companies', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          clientId: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: 'clients', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          projectId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'projects', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          // set for the document of a client PO (one per PO); deleted with the PO
          purchaseOrderId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'client_purchase_orders', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'CASCADE',
          },
          sourceId: masterFk(Sequelize, false),
          documentTypeId: masterFk(Sequelize, false),
          documentDate: { type: Sequelize.DATEONLY, allowNull: true },
          fileName: { type: Sequelize.STRING(255), allowNull: false },
          contentType: { type: Sequelize.STRING(100), allowNull: true },
          fileSize: { type: Sequelize.INTEGER, allowNull: true },
          file: { type: Sequelize.BLOB('long'), allowNull: false },
          remarks: { type: Sequelize.STRING(255), allowNull: true },
          uploadedBy: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: { model: 'users', key: 'id' },
            onUpdate: 'CASCADE',
            onDelete: 'SET NULL',
          },
          createdAt: { type: Sequelize.DATE, allowNull: false },
          updatedAt: { type: Sequelize.DATE, allowNull: false },
        },
        { transaction }
      );
      await queryInterface.addIndex('client_documents', ['clientId', 'createdAt'], {
        name: 'idx_client_documents_client',
        transaction,
      });
      await queryInterface.addIndex('client_documents', ['projectId'], { name: 'idx_client_documents_project', transaction });
      await queryInterface.addIndex('client_documents', ['purchaseOrderId'], {
        unique: true,
        name: 'uq_client_documents_purchase_order',
        transaction,
      });

      /* 3. copy the PO documents already saved */
      await queryInterface.sequelize.query(
        `INSERT INTO client_documents
           (companyId, clientId, projectId, purchaseOrderId, sourceId, documentTypeId, documentDate,
            fileName, contentType, fileSize, file, remarks, uploadedBy, createdAt, updatedAt)
         SELECT po.companyId, po.clientId, po.projectId, po.id, src.id, typ.id,
                COALESCE(po.receivedOn, po.clientPoDate),
                COALESCE(po.documentName, CONCAT(po.poCode, '-document')), po.documentContentType,
                LENGTH(po.document), po.document, CONCAT('Purchase order ', po.poCode),
                po.createdBy, po.createdAt, NOW()
           FROM client_purchase_orders po
           JOIN master_dropdown_values src ON src.typeCode = :source AND src.name = 'Purchase Order'
           JOIN master_dropdown_values typ ON typ.typeCode = :type AND typ.name = 'Purchase Order'
          WHERE po.document IS NOT NULL`,
        { replacements: { source: SOURCE, type: TYPE }, transaction }
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  // client_purchase_orders still has its document columns at this point (the next migration's
  // down puts the files back first), so dropping the table loses nothing of the POs.
  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.dropTable('client_documents', { transaction });
      await queryInterface.sequelize.query(
        'DELETE FROM master_dropdown_values WHERE typeCode IN (:codes)',
        { replacements: { codes: [SOURCE, TYPE] }, transaction }
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },
};
