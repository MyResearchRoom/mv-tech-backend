const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const twoDigitsToWords = (num) => {
  if (num === 0) return '';
  if (num < 20) return ONES[num];
  const t = Math.floor(num / 10);
  const o = num % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
};

const threeDigitsToWords = (num) => {
  const h = Math.floor(num / 100);
  const rem = num % 100;
  const parts = [];
  if (h > 0) parts.push(`${ONES[h]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
};

const integerToIndianWords = (n) => {
  let num = Math.floor(Math.abs(Number(n) || 0));
  if (num === 0) return 'Zero';

  const parts = [];
  const crore = Math.floor(num / 10000000);
  num %= 10000000;
  const lakh = Math.floor(num / 100000);
  num %= 100000;
  const thousand = Math.floor(num / 1000);
  num %= 1000;
  const rest = num;

  if (crore > 0) parts.push(`${integerToIndianWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (rest > 0) parts.push(threeDigitsToWords(rest));

  return parts.join(' ');
};

const amountInWords = (value) => {
  const rounded = Math.round((Number(value) || 0) * 100) / 100;
  const absVal = Math.abs(rounded);
  const rupees = Math.floor(absVal);
  const paise = Math.round((absVal - rupees) * 100);

  const sign = rounded < 0 ? 'Minus ' : '';
  const rupeePart = integerToIndianWords(rupees);
  if (paise > 0) {
    const paisePart = integerToIndianWords(paise);
    return `${sign}INR ${rupeePart} and ${paisePart} Paise Only`;
  }
  return `${sign}INR ${rupeePart} Only`;
};

module.exports = {
  amountInWords,
  integerToIndianWords,
};
