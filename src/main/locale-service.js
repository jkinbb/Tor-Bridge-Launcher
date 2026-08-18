const fs = require('node:fs');
const path = require('node:path');

const MAX_LOCALE_FILE_BYTES = 256 * 1024;
const CODE_PATTERN = /^[A-Za-z0-9-]{2,8}$/;

function readLocaleFile(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size > MAX_LOCALE_FILE_BYTES) throw new Error('Locale file is not supported.');
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const meta = parsed?.$meta;
  const code = String(meta?.code || '').trim();
  const name = String(meta?.name || '').trim();
  if (!CODE_PATTERN.test(code) || !name || name.length > 80) throw new Error('Locale metadata is invalid.');

  const strings = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (key === '$meta') continue;
    if (!/^[a-z][a-z0-9.-]{1,80}$/i.test(key) || typeof value !== 'string' || value.length > 2000) continue;
    strings[key] = value;
  }
  return { code: code.toLowerCase(), name, strings };
}

function loadLocales({ builtInDirectory, customDirectory, onWarning = () => {} }) {
  const locales = new Map();
  for (const fileName of fs.readdirSync(builtInDirectory)) {
    if (!fileName.endsWith('.json') || fileName.startsWith('template.')) continue;
    const locale = readLocaleFile(path.join(builtInDirectory, fileName));
    locales.set(locale.code, locale);
  }
  if (!locales.has('en')) throw new Error('Built-in English locale is missing.');

  try {
    fs.mkdirSync(customDirectory, { recursive: true });
    for (const fileName of fs.readdirSync(customDirectory)) {
      if (!fileName.endsWith('.json')) continue;
      try {
        const locale = readLocaleFile(path.join(customDirectory, fileName));
        if (locale.code === 'en' || locale.code === 'ru') {
          onWarning(`Custom locale ${locale.code} was ignored because this code is reserved.`);
          continue;
        }
        locales.set(locale.code, locale);
      } catch {
        onWarning(`Invalid custom locale file was ignored: ${fileName}`);
      }
    }
  } catch (error) {
    onWarning(`Custom locales are unavailable: ${error.message}`);
  }

  const english = locales.get('en').strings;
  return [...locales.values()]
    .map((locale) => ({
      code: locale.code,
      name: locale.name,
      strings: { ...english, ...locale.strings },
      custom: locale.code !== 'en' && locale.code !== 'ru',
    }))
    .sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.name.localeCompare(b.name)));
}

function validateLocaleFiles({ builtInDirectory }) {
  const rawLocales = new Map();
  for (const fileName of fs.readdirSync(builtInDirectory)) {
    if (!fileName.endsWith('.json') || fileName.startsWith('template.')) continue;
    const locale = readLocaleFile(path.join(builtInDirectory, fileName));
    rawLocales.set(locale.code, locale);
  }
  const english = rawLocales.get('en');
  if (!english) return ['en: missing built-in English locale'];
  const englishKeys = Object.keys(english.strings);
  const errors = [];
  for (const code of ['en', 'ru']) {
    const locale = rawLocales.get(code);
    if (!locale) { errors.push(`${code}: missing built-in locale`); continue; }
    for (const key of englishKeys) {
      if (!Object.hasOwn(locale.strings, key) || !String(locale.strings[key]).trim()) errors.push(`${code}: missing ${key}`);
    }
    for (const key of Object.keys(locale.strings)) {
      if (!Object.hasOwn(english.strings, key)) errors.push(`${code}: unknown ${key}`);
    }
  }
  return errors;
}

module.exports = { loadLocales, validateLocaleFiles, readLocaleFile };
