'use strict';

const fs = require('fs');

const release = JSON.parse(fs.readFileSync('version.json', 'utf8'));
const versions = {
  shared: release.version,
  mobile: release.mobile,
  desktop: release.desktop
};

for (const [name, version] of Object.entries(versions)) {
  if (!/^\d+\.\d+\.\d+$/.test(String(version || ''))) {
    throw new Error('Invalid ' + name + ' version in version.json');
  }
}

const files = [
  ['index.html', /(<meta\s+name="app-version"\s+content=")[^"]+(")/, versions.shared],
  ['sw.js', /(const APP_VERSION\s*=\s*')[^']+(';)/, versions.shared],
  ['mobile/overview-mobile.html', /(<!--\s*overview-version:\s*)[0-9.]+(\s*-->)/, versions.mobile],
  ['desktop/screens/settings/configuracoes-desktop.html', /(<!--\s*overview-version:\s*)[0-9.]+(\s*-->)/, versions.desktop],
  ['desktop/screens/overview/inicio-desktop.html', /(<!--\s*overview-version:\s*)[0-9.]+(\s*-->)/, versions.desktop],
  ['mobile/overview-mobile.css', /(\/\*\s*overview-version:\s*)[0-9.]+(\s*\*\/)/, versions.mobile],
  ['desktop/overview-desktop.css', /(\/\*\s*overview-version:\s*)[0-9.]+(\s*\*\/)/, versions.desktop]
];

for (const [file, pattern, version] of files) {
  const source = fs.readFileSync(file, 'utf8');
  if (!pattern.test(source)) {
    throw new Error('Version marker not found in ' + file);
  }
  fs.writeFileSync(
    file,
    source.replace(pattern, (_, before, after) => before + version + after)
  );
}
