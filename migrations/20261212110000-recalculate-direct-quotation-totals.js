'use strict';

// Data fix. The DirectQuotation / DirectQuotationItem models shared one `money` attribute object,
// so Sequelize mapped every amount field to a single column. Quotations saved before the model fix
// have wrong amounts: line taxable / GST / total = 0, quotation subTotal = sum of rates, other totals 0.
// This recalculates every saved line, quotation total and payment milestone from the stored
// quantity, rate, GST % and tax type, with the same rules as controllers/directQuotationController.js.
// Down is a no-op: the old values were wrong.

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

// Same as calculateLine in directQuotationController.js
const calculateLine = ({ quantity, unitPrice, gstRate }, taxType) => {
  const taxableAmount = round2(Number(quantity) * Number(unitPrice));
  const gstAmount = round2((taxableAmount * Number(gstRate)) / 100);
  const interState = taxType === 'INTER_STATE';
  const cgstAmount = interState ? 0 : round2(gstAmount / 2);
  return {
    taxableAmount,
    cgstAmount,
    sgstAmount: interState ? 0 : round2(gstAmount - cgstAmount),
    igstAmount: interState ? gstAmount : 0,
    gstAmount,
    totalPrice: round2(taxableAmount + gstAmount),
  };
};

module.exports = {
  async up(queryInterface) {
    const { sequelize } = queryInterface;
    const select = (sql, replacements, transaction) =>
      sequelize.query(sql, { replacements, transaction, type: sequelize.QueryTypes.SELECT });

    await sequelize.transaction(async (transaction) => {
      const quotations = await select('SELECT id, taxType FROM direct_quotations', {}, transaction);

      for (const quotation of quotations) {
        const lines = await select(
          'SELECT id, quantity, unitPrice, gstRate FROM direct_quotation_items WHERE quotationId = :id',
          { id: quotation.id },
          transaction
        );

        const sum = { subTotal: 0, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, gstTotal: 0, grandTotal: 0 };
        for (const line of lines) {
          const v = calculateLine(line, quotation.taxType);
          await sequelize.query(
            `UPDATE direct_quotation_items
                SET taxableAmount = :taxableAmount, cgstAmount = :cgstAmount, sgstAmount = :sgstAmount,
                    igstAmount = :igstAmount, gstAmount = :gstAmount, totalPrice = :totalPrice
              WHERE id = :id`,
            { replacements: { ...v, id: line.id }, transaction }
          );
          sum.subTotal += v.taxableAmount;
          sum.cgstTotal += v.cgstAmount;
          sum.sgstTotal += v.sgstAmount;
          sum.igstTotal += v.igstAmount;
          sum.gstTotal += v.gstAmount;
          sum.grandTotal += v.totalPrice;
        }
        const totals = Object.fromEntries(Object.entries(sum).map(([key, value]) => [key, round2(value)]));

        await sequelize.query(
          `UPDATE direct_quotations
              SET subTotal = :subTotal, cgstTotal = :cgstTotal, sgstTotal = :sgstTotal,
                  igstTotal = :igstTotal, gstTotal = :gstTotal, grandTotal = :grandTotal
            WHERE id = :id`,
          { replacements: { ...totals, id: quotation.id }, transaction }
        );

        // Milestone amounts (same as buildPaymentRows): the last one takes the rounding difference
        const terms = await select(
          'SELECT id, percent FROM direct_quotation_payment_terms WHERE quotationId = :id ORDER BY sortOrder, id',
          { id: quotation.id },
          transaction
        );
        let allocated = 0;
        for (const [index, term] of terms.entries()) {
          const amount =
            index === terms.length - 1
              ? round2(totals.grandTotal - allocated)
              : round2((totals.grandTotal * Number(term.percent)) / 100);
          allocated = round2(allocated + amount);
          await sequelize.query('UPDATE direct_quotation_payment_terms SET amount = :amount WHERE id = :id', {
            replacements: { amount, id: term.id },
            transaction,
          });
        }
      }
    });
  },

  async down() {
    // nothing to undo: the amounts before this fix were wrong
  },
};
