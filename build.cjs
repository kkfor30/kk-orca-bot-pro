'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {Script} = require('node:vm')
const {version} = require('./package.json')
const read = file => fs.readFileSync(path.join(__dirname, file),'utf8').replace(/\r\n/g,'\n')
const text = [
  '/* Orca Bot Groups for Windows\n' + read('LICENSE').trim() + '\n*/',
  '(function () { "use strict";',
  'var __OBG_VERSION__ = ' + JSON.stringify(version) + ';',
  'var OBG_MANAGER_CSS=' + JSON.stringify(read('src/manager.css')) + ';',
  read('src/model.js'), read('src/transfer.js'), read('src/compatibility.js'), read('src/renderer.js'), read('src/manager.js'), '})();\n'
].join('\n')
new Script(text, {filename:'sidebar.js'})
fs.mkdirSync(path.join(__dirname,'dist'),{recursive:true})
fs.writeFileSync(path.join(__dirname,'dist','sidebar.js'),text)
console.log('已构建 dist/sidebar.js ' + version)
