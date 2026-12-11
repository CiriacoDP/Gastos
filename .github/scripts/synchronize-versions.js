'use strict';

const fs = require('fs');

const release = JSON.parse(fs.readFileSync('version.json', 'utf8'));
const version = release.version;

if (!/^\d+\.\d+\.\d+$/.test(String(version || ''))) {
  throw new Error('Invalid version in version.json');
}

const files = [
  ['index.html', /(<meta\s+name="app-version"\s+content=")[^"]+(")/, version],
  ['sw.js', /(const APP_VERSION\s*=\s*')[^']+(';)/, version]
];

for (const [file, pattern, fileVersion] of files) {
  const source = fs.readFileSync(file, 'utf8');
  if (!pattern.test(source)) {
    throw new Error('Version marker not found in ' + file);
  }
  fs.writeFileSync(
    file,
    source.replace(pattern, (_, before, after) => before + fileVersion + after)
  );
}
