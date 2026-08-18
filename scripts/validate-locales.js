const path = require('node:path');
const { validateLocaleFiles } = require('../src/main/locale-service');

const errors = validateLocaleFiles({ builtInDirectory: path.join(__dirname, '..', 'src', 'locales') });
if (errors.length) {
  console.error('Locale validation failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log('Locale validation passed.');
