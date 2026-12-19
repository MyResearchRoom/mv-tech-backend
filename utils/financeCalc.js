const { amountInWords } = require('./amountInWords');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const computeInvoiceTotals = (lines = [], { isIntraState = true } = {}) => {
  const calculatedLines = (lines || []).map((line, index) => {
    const qty = round2(line.qty);
    const rate = round2(line.rate);
    const gstRate = round2(line.gstRate);
    const amount = round2(qty * rate);
    return {
      ...line,
      sno: line.sno ?? index + 1,
      qty,
      unit: String(line.unit || 'NOS').trim() || 'NOS',
      rate,
      gstRate,
      amount,
    };
  });

  // Group lines by GST rate before applying tax splits
  const groupMap = new Map();
  let subTotal = 0;
  for (const line of calculatedLines) {
    subTotal = round2(subTotal + line.amount);
    const rateKey = line.gstRate;
    groupMap.set(rateKey, round2((groupMap.get(rateKey) || 0) + line.amount));
  }

  let taxableTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  const taxSummary = Array.from(groupMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([gstRate, taxableValue]) => {
      const taxable = round2(taxableValue);
      let cgstAmount = 0;
      let sgstAmount = 0;
      let igstAmount = 0;

      if (gstRate > 0) {
        if (isIntraState) {
          cgstAmount = round2((taxable * gstRate) / 200);
          sgstAmount = cgstAmount;
        } else {
          igstAmount = round2((taxable * gstRate) / 100);
        }
      }

      const totalTax = round2(cgstAmount + sgstAmount + igstAmount);
      taxableTotal = round2(taxableTotal + taxable);
      cgstTotal = round2(cgstTotal + cgstAmount);
      sgstTotal = round2(sgstTotal + sgstAmount);
      igstTotal = round2(igstTotal + igstAmount);

      return {
        gstRate,
        label: `TAX @ ${Number(gstRate)}%`,
        taxableValue: taxable,
        cgstAmount,
        sgstAmount,
        igstAmount,
        totalTax,
      };
    });

  const totalTaxAmount = round2(cgstTotal + sgstTotal + igstTotal);
  const totalBeforeRound = round2(taxableTotal + totalTaxAmount);
  const grandTotal = Math.round(totalBeforeRound);
  const roundOff = round2(grandTotal - totalBeforeRound);

  return {
    lines: calculatedLines,
    taxSummary,
    subTotal,
    taxableTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    totalTaxAmount,
    totalBeforeRound,
    roundOff,
    grandTotal,
    amountInWords: amountInWords(grandTotal),
    taxAmountInWords: amountInWords(totalTaxAmount),
  };
};

module.exports = {
  round2,
  computeInvoiceTotals,
};
