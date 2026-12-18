const fs = require('fs');
const path = require('path');
function runtime() {
  const config = require('../package.json').build;
  const vendor = path.resolve(__dirname, '..', config.electronDist, 'electron.exe');
  if (fs.existsSync(vendor)) return vendor;
  console.warn('本地发布运行时不存在，使用 npm 安装的 Electron。发布前需要核对运行时版本。');
  return require('electron');
}
module.exports = { runtime };
