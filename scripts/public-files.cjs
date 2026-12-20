const fs = require('node:fs');
const path = require('node:path');

const files = [
  'index.html',
  'assets/app.js',
  'assets/backup.js',
  'assets/charts.js',
  'assets/components.css',
  'assets/core.js',
  'assets/flow-wasm.js',
  'assets/favicon.svg',
  'assets/fonts/OFL.txt',
  'assets/fonts/plus-jakarta-sans.woff2',
  'assets/lunar-data.js',
  'assets/lunar.js',
  'assets/responsive.css',
  'assets/styles.css',
  'assets/sync.css',
  'assets/sync.js',
  'assets/sync-ui.js',
];

module.exports = files;

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const destination = path.join(root, '_site');
  // Refuse an existing destination so files from an earlier build cannot be published.
  fs.mkdirSync(destination);
  for (const file of ['.nojekyll', ...files]) {
    const target = path.join(destination, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, file), target);
  }
}
