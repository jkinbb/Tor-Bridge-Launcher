const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const rendererPath = path.join(__dirname, '..', 'src', 'renderer', 'renderer.js');

test('renders history translations as text rather than assigning history innerHTML', () => {
  const source = fs.readFileSync(rendererPath, 'utf8');
  assert.doesNotMatch(source, /controls\.history\.innerHTML\s*=/);
  assert.match(source, /function textCell\(text, className = ''\)/);
  assert.match(source, /cell\.textContent = text/);
  assert.match(source, /cell\.append\(flag, document\.createTextNode\(countryFor\(code\)\)\)/);
});

test('keeps dynamic texts out of the generic data-i18n pass so language switches do not wipe them', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const renderer = fs.readFileSync(rendererPath, 'utf8');
  // These elements are refreshed from live state; a data-i18n attribute would
  // make applyStaticTranslations overwrite them with static default strings
  // (this is how the diagnostic log used to vanish on language change).
  for (const id of ['log-output', 'status-text', 'bundle-hint', 'diagnostic-status', 'connection-stage', 'connection-detail', 'circuit-stage', 'circuit-detail']) {
    assert.doesNotMatch(html, new RegExp(`id="${id}"[^>]*data-i18n`), id);
  }
  assert.match(renderer, /renderReport\(await window\.launcher\.getReport\(\)\)/);
});
