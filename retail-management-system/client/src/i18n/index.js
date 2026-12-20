import { en } from './en';
import { te } from './te';
import { hi } from './hi';

export const SUPPORTED_LANGUAGES = ['en', 'hi', 'te'];

export const LANGUAGE_META = {
  en: { id: 'en', label: 'English', native: 'English', short: 'EN', locale: 'en-IN', bcp47: 'en-IN' },
  hi: { id: 'hi', label: 'Hindi', native: 'हिन्दी', short: 'हिन्दी', locale: 'hi-IN', bcp47: 'hi-IN' },
  te: { id: 'te', label: 'Telugu', native: 'తెలుగు', short: 'తెలుగు', locale: 'te-IN', bcp47: 'te-IN' }
};

export const LANGUAGE_LIST = [
  LANGUAGE_META.en,
  LANGUAGE_META.hi,
  LANGUAGE_META.te
];

export const TRANSLATIONS = { en, te, hi };

export const normalizeAppLang = (lang) => (
  SUPPORTED_LANGUAGES.includes(lang) ? lang : 'en'
);

const lookupPath = (obj, path) => {
  if (!obj || !path) return undefined;
  return path.split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
};

export const interpolate = (template, params = {}) => {
  if (typeof template !== 'string') return template;
  return template.replace(/\{(\w+)\}/g, (_, key) => (
    params[key] !== undefined && params[key] !== null ? String(params[key]) : ''
  ));
};

export const translate = (lang, key, params) => {
  const safeLang = normalizeAppLang(lang);
  const raw = lookupPath(TRANSLATIONS[safeLang], key)
    ?? lookupPath(TRANSLATIONS.en, key)
    ?? key;
  return params ? interpolate(raw, params) : raw;
};

/**
 * Translate standard stock unit names while leaving custom user-entered units intact.
 */
export const translateUnit = (lang, unit) => {
  if (!unit) return translate(lang, 'units.units');
  const norm = String(unit).trim().toLowerCase();
  const safeLang = normalizeAppLang(lang);
  const found = TRANSLATIONS[safeLang]?.units?.[norm];
  return found || String(unit);
};

// Map common English backend error strings to localized client messages without altering backend APIs
const BACKEND_ERROR_MAP = [
  ['Please enter both login identifier and password.', 'auth.valMissingLogin'],
  ['Invalid login credentials.', 'auth.valInvalidCreds'],
  ['Please select a product.', 'worker.valSelectProduct'],
  ['Failed to save preferences.', 'settings.toastPrefsSaved'],
  ['Name, username, and password are required.', 'workers.toastAddFailed'],
  ['Failed to record sale.', 'sales.toastFailed'],
  ['Failed to create branch.', 'owner.toastCreateBranchFailed'],
  ['Failed to switch branch.', 'owner.toastSwitchFailed'],
  ['Failed to update shop details.', 'owner.toastUpdateShopFailed'],
  ['Failed to add product.', 'owner.toastAddProductFailed'],
  ['Failed to update product.', 'owner.toastUpdateProductFailed'],
  ['Failed to delete product.', 'owner.toastDeleteProductFailed'],
  ['Failed to save merchant.', 'merchants.toastSaveFailed'],
  ['Failed to delete merchant.', 'merchants.toastDeleteFailed'],
  ['Failed to add worker.', 'workers.toastAddFailed'],
  ['Failed to update worker.', 'workers.toastUpdateFailed'],
  ['Failed to delete worker.', 'workers.toastDeleteFailed']
];

const BACKEND_EXACT_LOCALIZED = {
  'Please enter both login identifier and password.': {
    te: 'దయచేసి లాగిన్ ID మరియు పాస్‌వర్డ్ రెండింటినీ నమోదు చేయండి.',
    hi: 'कृपया लॉगिन ID और पासवर्ड दोनों दर्ज करें।'
  },
  'Invalid login credentials.': {
    te: 'తప్పు లాగిన్ వివరాలు.',
    hi: 'अमान्य लॉगिन विवरण।'
  },
  'Insufficient stock for this sale.': {
    te: 'ఈ అమ్మకానికి సరిపడా స్టాక్ లేదు.',
    hi: 'इस बिक्री के लिए पर्याप्त स्टॉक नहीं है।'
  },
  'A worker with this username already exists.': {
    te: 'ఈ యూజర్‌నేమ్‌తో ఇప్పటికే ఒక సిబ్బంది ఉన్నారు.',
    hi: 'इस यूज़रनेम से पहले से एक कर्मचारी मौजूद है।'
  },
  'Password must be at least 6 characters.': {
    te: 'పాస్‌వర్డ్ కనీసం 6 అక్షరాలు ఉండాలి.',
    hi: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।'
  },
  'Username must be at least 3 characters.': {
    te: 'యూజర్‌నేమ్ కనీసం 3 అక్షరాలు ఉండాలి.',
    hi: 'यूज़रनेम कम से कम 3 अक्षरों का होना चाहिए।'
  },
  'An account with this email already exists.': {
    te: 'ఈ ఇమెయిల్‌తో ఇప్పటికే ఒక ఖాతా ఉంది.',
    hi: 'इस ईमेल से पहले से एक खाता मौजूद है।'
  },
  'Invalid or expired OTP.': {
    te: 'తప్పు లేదా గడువు ముగిసిన OTP.',
    hi: 'अमान्य या समाप्त हो चुका OTP।'
  },
  'Authentication failed.': {
    te: 'ప్రామాణీకరణ విఫలమైంది.',
    hi: 'प्रमाणीकरण विफल रहा।'
  },
  'Product not found.': {
    te: 'వస్తువు కనుగొనబడలేదు.',
    hi: 'उत्पाद नहीं मिला।'
  }
};

export const translateBackendMessage = (lang, msg, fallbackKey = '') => {
  const safeLang = normalizeAppLang(lang);
  if (!msg) return fallbackKey ? translate(safeLang, fallbackKey) : '';
  if (safeLang === 'en') return msg;
  const exact = BACKEND_EXACT_LOCALIZED[msg]?.[safeLang];
  if (exact) return exact;
  const mapped = BACKEND_ERROR_MAP.find(([enMsg]) => enMsg === msg);
  if (mapped && fallbackKey) return translate(safeLang, fallbackKey);
  if (mapped) return translate(safeLang, mapped[1]);
  return msg;
};
