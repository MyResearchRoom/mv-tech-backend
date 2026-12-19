const parseDateObj = (input) => {
  if (!input) return new Date();
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? new Date() : input;
  const raw = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const [y, m, d] = raw.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  const dt = new Date(raw);
  return Number.isNaN(dt.getTime()) ? new Date() : dt;
};

const fyParts = (input) => {
  const dt = parseDateObj(input);
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String(startYear + 1).slice(-2);
  const startShort = String(startYear).slice(-2);
  return { startYear, startShort, endShort };
};

const fyLabel = (input) => {
  const { startYear, endShort } = fyParts(input);
  return `${startYear}-${endShort}`;
};

const fyShort = (input) => {
  const { startShort, endShort } = fyParts(input);
  return `${startShort}-${endShort}`;
};

const formatYmd = (input) => {
  if (!input) return new Date().toISOString().slice(0, 10);
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}/.test(input.trim())) {
    return input.trim().slice(0, 10);
  }
  return parseDateObj(input).toISOString().slice(0, 10);
};

const todayYmd = () => new Date().toISOString().slice(0, 10);

const addDaysYmd = (ymd, days) => {
  const dt = parseDateObj(formatYmd(ymd));
  dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
  return dt.toISOString().slice(0, 10);
};

module.exports = {
  fyLabel,
  fyShort,
  formatYmd,
  todayYmd,
  addDaysYmd,
};
