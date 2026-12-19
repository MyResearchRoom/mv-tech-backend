// Isolated service tests for contractor work orders. Models are in-memory doubles; these are not MySQL tests.
// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const SERVICE = path.join(__dirname, '../services/contractorWorkOrderService.js');

function fixture() {
  const workOrders = [
    { id: 1, status: 'ISSUED', woNumber: 'WO/00001/26-27', projectId: 5 },
    { id: 2, status: 'DRAFT', woNumber: 'WO/00002/26-27', projectId: 5 },
  ];
  const lines = [
    { id: 10, workOrderId: 1, description: 'Cable installation', unit: 'm', quantity: '100.00', rate: '25.00', gstRate: '18.00' },
    { id: 20, workOrderId: 2, description: 'Panel', unit: 'Nos', quantity: '5.00', rate: '900.00', gstRate: '18.00' },
  ];
  const contractors = [
    { id: 1, name: 'Test Contractor', status: 'ACTIVE', contractorCode: 'CON-0001', city: 'Pune' },
    { id: 2, name: 'Inactive', status: 'INACTIVE' },
  ];
  const orders = [];
  const items = [];
  const row = (data) => ({ ...data, toJSON() { return { ...this }; }, async update(values) { Object.assign(this, values); } });

  const ContractorWorkOrder = {
    LIVE_STATUSES: ['DRAFT', 'SUBMITTED', 'ISSUED'],
    findAll: async ({ where }) =>
      orders.filter((o) => o.workOrderId === Number(where.workOrderId)).map((o) => ({
        ...o,
        toJSON: () => ({
          ...o,
          items: items.filter((i) => i.contractorWorkOrderId === o.id),
          contractor: contractors.find((c) => c.id === o.contractorId) || null,
        }),
      })),
    findOne: async ({ where }) => {
      if (where.coNumber) return orders[orders.length - 1] || null;
      return orders.find((o) => o.id === Number(where.id) && o.workOrderId === Number(where.workOrderId)) || null;
    },
    create: async (data) => {
      const created = row({ id: orders.length + 1, createdAt: new Date(), ...data });
      orders.push(created);
      return created;
    },
  };
  const ContractorWorkOrderItem = {
    // SUM(quantity) per work order line over live contractor work orders (except one)
    findAll: async ({ include }) => {
      const where = include[0].where;
      // where.id = { [Op.ne]: id } (a symbol key)
      const exceptId = where.id ? where.id[Object.getOwnPropertySymbols(where.id)[0]] : null;
      const live = orders.filter((o) => o.workOrderId === Number(where.workOrderId) && where.status.includes(o.status) && o.id !== exceptId).map((o) => o.id);
      const sums = new Map();
      for (const item of items.filter((i) => live.includes(i.contractorWorkOrderId))) {
        sums.set(item.workOrderItemId, (sums.get(item.workOrderItemId) || 0) + item.quantity);
      }
      return [...sums].map(([workOrderItemId, assigned]) => ({ workOrderItemId, assigned }));
    },
    destroy: async ({ where }) => {
      for (let i = items.length - 1; i >= 0; i -= 1) if (items[i].contractorWorkOrderId === where.contractorWorkOrderId) items.splice(i, 1);
    },
    bulkCreate: async (rows) => items.push(...rows),
  };
  const models = {
    sequelize: { transaction: (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }), fn: () => null, col: () => null },
    WorkOrder: { findByPk: async (id) => workOrders.find((w) => w.id === Number(id)) || null },
    WorkOrderItem: { findAll: async ({ where }) => lines.filter((l) => l.workOrderId === Number(where.workOrderId)) },
    Contractor: { findByPk: async (id) => contractors.find((c) => c.id === Number(id)) || null },
    ContractorWorkOrder,
    ContractorWorkOrderItem,
  };
  const stubs = {
    '../models': models,
    './activityLogService': { logActivity: async () => {} },
    './salesOrderService': { financialYear: () => '26-27' },
    '../utils/constants': { ACTIVITY_ACTIONS: new Proxy({}, { get: (_, key) => key }) },
  };

  // load the service with the stubs in place of its requires
  const original = Module.prototype.require;
  Module.prototype.require = function require(name) {
    return Object.prototype.hasOwnProperty.call(stubs, name) ? stubs[name] : original.apply(this, arguments);
  };
  delete require.cache[SERVICE];
  const service = require(SERVICE);
  Module.prototype.require = original;

  const body = (qty = 40, rate = 10, extra = {}) => ({
    contractor: { id: 1, name: 'Forged name' },
    coDate: '2026-12-16',
    startDate: '2026-12-17',
    completionDate: '2026-12-18',
    paymentTerms: 'After work',
    scopeOfWork: 'Cable',
    terms: 'Safety',
    items: [{ workOrderItemId: 10, quantity: qty, rate, ...extra }],
    ...(extra.header || {}),
  });
  return { service, body, orders, items };
}

test('saves header and lines with GST and totals; contractor details come from the contractor master', async () => {
  const { service, body, items, orders } = fixture();
  await service.save(1, null, body(), 7);
  const [co] = await service.list(1);
  assert.equal(co.number, 'CWO/00001/26-27');
  assert.equal(orders[0].contractorName, undefined); // not copied onto the contractor work order
  assert.equal(co.contractor.name, 'Test Contractor'); // the body's "Forged name" is ignored
  assert.equal(co.contractor.address, 'Pune');
  assert.equal(items[0].woRate, 25);
  assert.equal(items[0].gstRate, 18); // default: the work order line's GST %
  assert.equal(items[0].gstAmount, 72);
  assert.equal(items[0].totalAmount, 472);
  assert.equal(co.subTotal, 400);
  assert.equal(co.gstAmount, 72);
  assert.equal(co.grandTotal, 472);
  assert.equal('retentionPercent' in orders[0], false);
  assert.equal(co.status, 'DRAFT');
  assert.equal((await service.assigned(1)).get(10), 40);
});

test('a line can have its own GST %', async () => {
  const { service, body, items } = fixture();
  await service.save(1, null, body(10, 100, { gstRate: 12 }), 7);
  assert.equal(items[0].gstRate, 12);
  assert.equal(items[0].gstAmount, 120);
});

test('blocks over-allocation, duplicate and foreign lines, inactive contractor and a work order not issued', async () => {
  const { service, body } = fixture();
  await service.save(1, null, body(60), 7);
  await assert.rejects(service.save(1, null, body(41), 7), /still with the company/);
  await assert.rejects(service.save(1, null, { ...body(1), items: [...body(1).items, ...body(1).items] }, 7), /twice/);
  await assert.rejects(service.save(1, null, { ...body(), items: [{ workOrderItemId: 20, quantity: 1, rate: 1 }] }, 7), /not part/);
  await assert.rejects(service.save(1, null, { ...body(), contractor: { id: 2 } }, 7), /active contractor/);
  await assert.rejects(service.save(2, null, body(), 7), /issued/);
});

test('editing a draft leaves out its own quantity; another contractor can take the rest', async () => {
  const { service, body } = fixture();
  await service.save(1, null, body(40), 7);
  await service.save(1, 1, body(75), 7);
  await service.save(1, null, body(25), 7);
  assert.equal((await service.assigned(1)).get(10), 100);
  await assert.rejects(service.save(1, 1, body(76), 7), /still with the company/);
});

test('status flow and permissions; a cancelled order gives its quantity back', async () => {
  const { service, body } = fixture();
  await service.save(1, null, body(), 7);
  await assert.rejects(service.action(1, 1, 'approve', {}, 7, true), /can't be approved/);
  await service.action(1, 1, 'submit', {}, 7, false);
  await assert.rejects(service.action(1, 1, 'approve', {}, 7, false), /admin/);
  await assert.rejects(service.action(1, 1, 'reject', {}, 7, true), /reason/);
  await service.action(1, 1, 'reject', { reason: 'Review rates' }, 7, true);
  assert.equal((await service.list(1))[0].status, 'DRAFT');
  await service.action(1, 1, 'submit', {}, 7, false);
  await service.action(1, 1, 'approve', {}, 7, true);
  await assert.rejects(service.save(1, 1, body(), 7), /draft/);
  await service.action(1, 1, 'cancel', { reason: 'Not needed' }, 7, false);
  assert.equal((await service.list(1))[0].status, 'CANCELLED');
  assert.equal((await service.assigned(1)).get(10), undefined);
  await service.save(1, null, body(100), 7);
});

test('invalid dates, amounts, rates and GST are rejected', async () => {
  const { service, body } = fixture();
  for (const payload of [
    { ...body(), coDate: '2026-02-31' },
    { ...body(), completionDate: '2026-12-01' },
    body(10, 10, { gstRate: 29 }),
    body(10, -1),
    body(10, 'bad'),
    body(0, 10),
  ]) {
    await assert.rejects(service.save(1, null, payload, 7));
  }
});
