'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {Script} = require('node:vm')
const {version} = require('./package.json')
const read = file => fs.readFileSync(path.join(__dirname, file),'utf8').replace(/\r\n/g,'\n')
const text = [
  '/* kk OrcaBot Pro for Windows\n' + read('LICENSE').trim() + '\n*/',
  '(function () { "use strict";',
  'var __OBG_VERSION__ = ' + JSON.stringify(version) + ';',
  'var OBG_MANAGER_CSS=' + JSON.stringify(read('src/manager.css')) + ';',
  read('src/model.js'), read('src/folders.js'), read('src/transfer.js'), read('src/compatibility.js'), read('src/renderer.js'), read('src/manager.js'), '})();\n'
].join('\n')
new Script(text, {filename:'sidebar.js'})
function build(root) {
  fs.mkdirSync(path.join(root,'dist'),{recursive:true})
  fs.writeFileSync(path.join(root,'dist','sidebar.js'),text)
}
if (require.main === module) {
  build(__dirname)
  console.log('已构建 dist/sidebar.js ' + version)
}
module.exports = build
