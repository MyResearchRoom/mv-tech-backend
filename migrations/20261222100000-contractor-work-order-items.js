'use strict';



const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

// Indian financial year of a date, e.g. 2026-12-17 → 26-27
const financialYear = (value) => {
  const date = new Date(value || Date.now());
  const year = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return `${String(year).slice(-2)}-${String(year + 1).slice(-2)}`;
};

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
const tableExists = async (queryInterface, table) => {
  const tables = await queryInterface.showAllTables();
  return tables.map((row) => (typeof row === 'string' ? row : row.tableName || Object.values(row)[0])).includes(table);
};
const parseJson = (value) => {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const HEADER_COLUMNS = (Sequelize) => ({
  coNumber: { type: Sequelize.STRING(30), allowNull: true },
  coDate: { type: Sequelize.DATEONLY, allowNull: true },
  startDate: { type: Sequelize.DATEONLY, allowNull: true },
  completionDate: { type: Sequelize.DATEONLY, allowNull: true },

  // contractor details are read from contractors (contractorId)
  paymentTerms: { type: Sequelize.TEXT, allowNull: true },
  scopeOfWork: { type: Sequelize.TEXT, allowNull: true },
  terms: { type: Sequelize.TEXT, allowNull: true },

  subTotal: money(Sequelize),
  gstAmount: money(Sequelize),
  grandTotal: money(Sequelize),

  submittedAt: { type: Sequelize.DATE, allowNull: true },
  approvedAt: { type: Sequelize.DATE, allowNull: true },
  approvedBy: { type: Sequelize.INTEGER, allowNull: true },
  rejectReason: { type: Sequelize.STRING(500), allowNull: true },
  issuedAt: { type: Sequelize.DATE, allowNull: true },
  cancelledAt: { type: Sequelize.DATE, allowNull: true },
  cancelReason: { type: Sequelize.STRING(500), allowNull: true },
});

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const q = (sql, options) => queryInterface.sequelize.query(sql, options);

    /* contractor_work_orders: real columns */
    await addMissing(queryInterface, 'contractor_work_orders', HEADER_COLUMNS(Sequelize));

    /* contractor_work_order_items */
    if (!(await tableExists(queryInterface, 'contractor_work_order_items'))) {
      await queryInterface.createTable('contractor_work_order_items', {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        contractorWorkOrderId: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'contractor_work_orders', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        workOrderItemId: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'work_order_items', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        itemCode: { type: Sequelize.STRING(50), allowNull: true },
        description: { type: Sequelize.STRING(500), allowNull: false },
        hsnSac: { type: Sequelize.STRING(20), allowNull: true },
        unit: { type: Sequelize.STRING(50), allowNull: true },
        quantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
        woRate: money(Sequelize),
        rate: money(Sequelize),
        amount: money(Sequelize),
        gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
        gstAmount: money(Sequelize),
        totalAmount: money(Sequelize),
        sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        createdAt: { type: Sequelize.DATE, allowNull: false },
        updatedAt: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('contractor_work_order_items', ['contractorWorkOrderId', 'sortOrder'], { name: 'idx_cwo_items_order' });
      await queryInterface.addIndex('contractor_work_order_items', ['workOrderItemId'], { name: 'idx_cwo_items_wo_item' });
    }

    /* copy the JSON details of existing rows */
    const columns = await queryInterface.describeTable('contractor_work_orders');
    if (columns.details) {
      const rows = await q('SELECT id, status, details, createdAt FROM contractor_work_orders ORDER BY id ASC', { type: Sequelize.QueryTypes.SELECT });
      const woRates = new Map(
        (await q('SELECT id, rate FROM work_order_items', { type: Sequelize.QueryTypes.SELECT })).map((row) => [Number(row.id), round2(row.rate)])
      );
      const counters = new Map();
      const now = new Date();
      for (const row of rows) {
        const d = parseJson(row.details);
        const fy = financialYear(d.coDate || row.createdAt);
        const next = (counters.get(fy) || 0) + 1;
        counters.set(fy, next);
        const gstRate = round2(d.gstRate);
        const items = (Array.isArray(d.items) ? d.items : []).map((item, index) => {
          const amount = round2(item.amount ?? Number(item.quantity) * Number(item.rate));
          const gstAmount = round2((amount * gstRate) / 100);
          return {
            contractorWorkOrderId: row.id,
            workOrderItemId: Number(item.workOrderItemId),
            itemCode: null,
            description: String(item.description || 'Installation').slice(0, 500),
            hsnSac: item.hsnSac || null,
            unit: item.unit || null,
            quantity: round2(item.quantity),
            woRate: woRates.get(Number(item.workOrderItemId)) || 0,
            rate: round2(item.rate),
            amount,
            gstRate,
            gstAmount,
            totalAmount: round2(amount + gstAmount),
            sortOrder: index + 1,
            createdAt: now,
            updatedAt: now,
          };
        });
        const subTotal = round2(items.reduce((sum, item) => sum + item.amount, 0));
        const gstAmount = round2(items.reduce((sum, item) => sum + item.gstAmount, 0));
        await q(
          `UPDATE contractor_work_orders SET coNumber = :coNumber, coDate = :coDate, startDate = :startDate, completionDate = :completionDate,
             paymentTerms = :paymentTerms, scopeOfWork = :scopeOfWork, terms = :terms,
             subTotal = :subTotal, gstAmount = :gstAmount, grandTotal = :grandTotal,
             rejectReason = :rejectReason, cancelReason = :cancelReason, issuedAt = :issuedAt
           WHERE id = :id`,
          {
            replacements: {
              id: row.id,
              coNumber: `CWO/${String(next).padStart(5, '0')}/${fy}`,
              coDate: d.coDate || null,
              startDate: d.startDate || null,
              completionDate: d.completionDate || null,
              paymentTerms: d.paymentTerms || null,
              scopeOfWork: d.scopeOfWork || null,
              terms: d.terms || null,
              subTotal,
              gstAmount,
              grandTotal: round2(subTotal + gstAmount),
              rejectReason: d.rejectReason ? String(d.rejectReason).slice(0, 500) : null,
              cancelReason: d.cancelReason ? String(d.cancelReason).slice(0, 500) : null,
              issuedAt: d.issuedAt ? new Date(d.issuedAt) : null,
            },
          }
        );
        if (items.length) await queryInterface.bulkInsert('contractor_work_order_items', items);
      }
      await queryInterface.removeColumn('contractor_work_orders', 'details');
    }

    await queryInterface.addIndex('contractor_work_orders', ['coNumber'], { name: 'uq_contractor_work_orders_number', unique: true }).catch((error) => {
      if (!/Duplicate key name/i.test(String(error?.original?.message || error?.message))) throw error;
    });
  },

  async down(queryInterface, Sequelize) {
    // lines go back into a JSON "details" column (the status history is not rebuilt)
    await addMissing(queryInterface, 'contractor_work_orders', { details: { type: Sequelize.JSON, allowNull: true } });
    const q = (sql, options) => queryInterface.sequelize.query(sql, options);
    const rows = await q('SELECT * FROM contractor_work_orders', { type: Sequelize.QueryTypes.SELECT });
    for (const row of rows) {
      const items = (await tableExists(queryInterface, 'contractor_work_order_items'))
        ? await q('SELECT * FROM contractor_work_order_items WHERE contractorWorkOrderId = :id ORDER BY sortOrder, id', {
            replacements: { id: row.id },
            type: Sequelize.QueryTypes.SELECT,
          })
        : [];
      const [contractor] = await q('SELECT * FROM contractors WHERE id = :id', { replacements: { id: row.contractorId }, type: Sequelize.QueryTypes.SELECT });
      const c = contractor || {};
      const details = {
        contractor: {
          id: row.contractorId,
          name: c.name,
          contractorCode: c.contractorCode,
          address: [c.addressLine1, c.addressLine2, c.city, c.state, c.pincode].filter(Boolean).join(', '),
          gstin: c.gstin,
          pan: c.pan,
          contactPerson: c.contactPerson,
          phone: c.phone,
          email: c.email,
        },
        coDate: row.coDate,
        startDate: row.startDate,
        completionDate: row.completionDate,
        gstRate: items[0] ? Number(items[0].gstRate) : 0,
  
        paymentTerms: row.paymentTerms || '',
        scopeOfWork: row.scopeOfWork || '',
        terms: row.terms || '',
        items: items.map((item) => ({
          workOrderItemId: item.workOrderItemId,
          description: item.description,
          hsnSac: item.hsnSac,
          unit: item.unit,
          quantity: Number(item.quantity),
          rate: Number(item.rate),
          amount: Number(item.amount),
        })),
        subTotal: Number(row.subTotal),
        gstAmount: Number(row.gstAmount),
        grandTotal: Number(row.grandTotal),
        history: [],
      };
      await q('UPDATE contractor_work_orders SET details = :details WHERE id = :id', { replacements: { id: row.id, details: JSON.stringify(details) } });
    }
    if (await tableExists(queryInterface, 'contractor_work_order_items')) await queryInterface.dropTable('contractor_work_order_items');
    const indexes = await queryInterface.showIndex('contractor_work_orders');
    if (indexes.some((index) => index.name === 'uq_contractor_work_orders_number')) {
      await queryInterface.removeIndex('contractor_work_orders', 'uq_contractor_work_orders_number');
    }
    await removePresent(queryInterface, 'contractor_work_orders', Object.keys(HEADER_COLUMNS(Sequelize)));
  },
};
