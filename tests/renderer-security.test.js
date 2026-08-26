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
