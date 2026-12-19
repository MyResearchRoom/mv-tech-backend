const {
  Company,
  Client,
  ProspectProject,
} = require('../models');
const { toDataUrl } = require('../utils/getBase64File');
const { stateCodeFromGstin, stateCodeFromName, stateNameFromCode } = require('../utils/gstStates');

const dedupeAddressLines = (rawParts = []) => {
  const lines = [];
  for (const part of rawParts) {
    if (!part) continue;
    for (const seg of String(part).split(/\r?\n/)) {
      const cleaned = seg.trim();
      if (!cleaned) continue;
      if (!lines.some((l) => l.toLowerCase() === cleaned.toLowerCase())) {
        lines.push(cleaned);
      }
    }
  }
  return lines;
};

const formatCompanyAddress = (company, gstReg = null) => {
  const baseAddr = gstReg?.address || company?.registeredOfficeAddress || '';
  const lowerBase = baseAddr.toLowerCase();
  const cityPin = [
    company?.city && !lowerBase.includes(company.city.toLowerCase()) ? company.city : '',
    company?.state && !lowerBase.includes(company.state.toLowerCase()) ? company.state : '',
  ]
    .filter(Boolean)
    .join(', ');
  const withPin =
    cityPin && company?.pinCode && !lowerBase.includes(company.pinCode)
      ? `${cityPin} - ${company.pinCode}`
      : cityPin || (company?.pinCode && !lowerBase.includes(company.pinCode) ? company.pinCode : '');
  const country =
    company?.country && !lowerBase.includes(company.country.toLowerCase()) ? company.country : '';

  return dedupeAddressLines([baseAddr, withPin, country]).join('\n');
};

const extractGstStateCode = (gstReg) => {
  if (!gstReg) return '';
  return stateCodeFromGstin(gstReg.gstin) || stateCodeFromName(gstReg.state) || '';
};

const resolveSupplierProfile = async (
  companyId,
  placeOfSupplyStateCode = '',
  { gstinId = null, transaction = null } = {}
) => {
  const company = await Company.findByPk(companyId, {
    include: [
      {
        association: 'gstRegistrations',
        separate: true,
        order: [['id', 'ASC']],
      },
    ],
    transaction,
  });

  if (!company) return null;

  const regs = company.gstRegistrations || [];
  let selectedGstin = null;

  if (gstinId) {
    selectedGstin = regs.find((r) => Number(r.id) === Number(gstinId)) || null;
  }

  if (!selectedGstin && placeOfSupplyStateCode) {
    const targetCode = String(placeOfSupplyStateCode).padStart(2, '0');
    selectedGstin =
      regs.find(
        (r) =>
          extractGstStateCode(r) === targetCode &&
          r.gstRegistrationStatus === 'Registered'
      ) ||
      regs.find((r) => extractGstStateCode(r) === targetCode) ||
      null;
  }

  if (!selectedGstin) {
    selectedGstin =
      regs.find((r) => r.gstRegistrationStatus === 'Registered') || regs[0] || null;
  }

  const gstin = selectedGstin?.gstin || '';
  const pan = company.pan || (gstin.length >= 12 ? gstin.slice(2, 12) : '');
  const supplierStateCode =
    extractGstStateCode(selectedGstin) ||
    stateCodeFromName(company.state) ||
    '27';

  return {
    supplierGstinId: selectedGstin ? selectedGstin.id : null,
    supplierName: company.legalRegisteredName || company.companyName || '',
    supplierTradeName: company.companyName || company.legalRegisteredName || '',
    supplierAddress: formatCompanyAddress(company, selectedGstin),
    supplierGstin: gstin,
    supplierPan: pan,
    supplierStateCode,
    supplierPhone: company.financeMobile || company.mobileNumber || '',
    supplierEmail: company.financeEmail || company.officialEmail || '',
    logoDataUrl: company.logo ? toDataUrl(company.logo, company.logoContentType) : null,
    gstRegistrations: regs.map((r) => ({
      id: r.id,
      gstin: r.gstin,
      state: r.state,
      stateCode: extractGstStateCode(r),
      address: r.address,
      gstRegistrationStatus: r.gstRegistrationStatus,
    })),
  };
};

const formatClientAddress = (client) => {
  if (!client) return '';
  const base = client.billingAddress || client.location || '';
  const lower = base.toLowerCase();
  const cityState = [
    client.city && !lower.includes(client.city.toLowerCase()) ? client.city : '',
    client.state && !lower.includes(client.state.toLowerCase()) ? client.state : '',
  ]
    .filter(Boolean)
    .join(', ');
  const pinLine =
    client.pinCode && !lower.includes(client.pinCode)
      ? cityState
        ? `${cityState} - ${client.pinCode}`
        : client.pinCode
      : cityState;
  const country =
    client.country && !lower.includes(client.country.toLowerCase()) ? client.country : '';

  return dedupeAddressLines([base, pinLine, country]).join('\n');
};

const formatSiteAddress = (prospectProject, project) => {
  const base = prospectProject?.projectLocation || project?.location || '';
  const lower = base.toLowerCase();
  const cityState = [
    prospectProject?.city && !lower.includes(prospectProject.city.toLowerCase())
      ? prospectProject.city
      : '',
    prospectProject?.state && !lower.includes(prospectProject.state.toLowerCase())
      ? prospectProject.state
      : '',
  ]
    .filter(Boolean)
    .join(', ');
  const pin = prospectProject?.pincode || '';
  const pinLine =
    pin && !lower.includes(pin) ? (cityState ? `${cityState} - ${pin}` : pin) : cityState;
  const country = base || cityState ? 'India' : '';
  return dedupeAddressLines([base, pinLine, country]).join('\n');
};

const resolveBuyerProfile = async (clientId, project = null, { transaction = null } = {}) => {
  const [client, prospectProject] = await Promise.all([
    clientId ? Client.findByPk(clientId, { transaction }) : null,
    project?.sourceProspectProjectId
      ? ProspectProject.findByPk(project.sourceProspectProjectId, { transaction })
      : null,
  ]);

  const buyerName = client?.legalName || client?.name || project?.name || '';
  const buyerGstin = client?.gstin || '';
  const buyerStateCode =
    (client?.stateCode && /^\d{2}$/.test(client.stateCode) ? client.stateCode : '') ||
    stateCodeFromGstin(buyerGstin) ||
    stateCodeFromName(client?.state) ||
    '';
  const buyerAddress = formatClientAddress(client);
  const buyerContactPerson = client?.contactPerson || buyerName || '';

  const siteAddress = formatSiteAddress(prospectProject, project);
  const siteStateCode = stateCodeFromName(prospectProject?.state) || '';

  const shipName = buyerName;
  const shipAddress = siteAddress || buyerAddress;
  const shipStateCode = siteStateCode || buyerStateCode;

  const placeOfSupplyStateCode = siteStateCode || buyerStateCode || '27';
  const placeOfSupplyState =
    prospectProject?.state ||
    client?.state ||
    stateNameFromCode(placeOfSupplyStateCode) ||
    '';

  return {
    buyerName,
    buyerAddress,
    buyerGstin,
    buyerStateCode,
    buyerContactPerson,
    shipName,
    shipAddress,
    shipStateCode,
    placeOfSupplyStateCode,
    placeOfSupplyState,
  };
};

module.exports = {
  resolveSupplierProfile,
  resolveBuyerProfile,
};
