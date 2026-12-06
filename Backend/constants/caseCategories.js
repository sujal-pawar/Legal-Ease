// The one list of case categories. Used to file cases, describe lawyer specialisations and
// match litigants with lawyers. The frontend reads it from GET /api/meta/categories.
const CASE_CATEGORIES = [
  {
    key: 'criminal',
    label: 'Criminal',
    subTypes: ['Murder', 'Theft', 'Cheating/Fraud', 'Assault', 'Cyber crime', 'NDPS', 'Other']
  },
  {
    key: 'civil',
    label: 'Civil',
    subTypes: ['Property', 'Contract', 'Recovery of money', 'Injunction', 'Other']
  },
  {
    key: 'family',
    label: 'Family',
    subTypes: ['Divorce', 'Maintenance', 'Custody', 'Domestic violence', 'Other']
  },
  { key: 'consumer', label: 'Consumer', subTypes: ['Consumer complaint'] },
  { key: 'labour', label: 'Labour', subTypes: ['Wages', 'Termination', 'Other'] },
  { key: 'constitutional', label: 'Constitutional', subTypes: ['Writ petition', 'PIL'] }
];

const CATEGORY_KEYS = CASE_CATEGORIES.map((c) => c.key);

const isValidCategory = (key) => CATEGORY_KEYS.includes(key);

const isValidSubType = (key, subType) =>
  Boolean(CASE_CATEGORIES.find((c) => c.key === key)?.subTypes.includes(subType));

// Old filings stored a free-text case type such as "Criminal"; map it to a category key
const categoryFromLabel = (label) =>
  CASE_CATEGORIES.find((c) => c.label.toLowerCase() === String(label || '').trim().toLowerCase())?.key;

const REQUEST_EXPIRY_DAYS = 5;

module.exports = {
  CASE_CATEGORIES,
  CATEGORY_KEYS,
  isValidCategory,
  isValidSubType,
  categoryFromLabel,
  REQUEST_EXPIRY_DAYS
};
