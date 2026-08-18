const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadLocales, validateLocaleFiles } = require('../src/main/locale-service');

const builtInDirectory = path.join(__dirname, '..', 'src', 'locales');

test('validates complete bundled English and Russian locale files', () => {
  assert.deepEqual(validateLocaleFiles({ builtInDirectory }), []);
});

test('loads a partial custom locale with English fallback without executing content', () => {
  const customDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'tor-locale-'));
  fs.writeFileSync(path.join(customDirectory, 'de.json'), JSON.stringify({
    $meta: { code: 'de', name: 'Deutsch' },
    'button.connect': 'Tor verbinden',
  }));
  fs.writeFileSync(path.join(customDirectory, 'bad.json'), '{ not json');
  const warnings = [];
  const locales = loadLocales({ builtInDirectory, customDirectory, onWarning: (message) => warnings.push(message) });
  const german = locales.find((locale) => locale.code === 'de');
  assert.equal(german.name, 'Deutsch');
  assert.equal(german.strings['button.connect'], 'Tor verbinden');
  assert.equal(german.strings['button.stop'], 'Stop');
  assert.equal(warnings.length, 1);
  fs.rmSync(customDirectory, { recursive: true, force: true });
});
