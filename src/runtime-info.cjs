'use strict'
// Only ask the CLI shipped next to this Orca for its version and local host labels.
const {execFile}=require('node:child_process')
const path=require('node:path')
function hostLabels(items) {
  const labels=Object.create(null)
  for (const h of items || []) {
    if(!h || typeof h.id!=='string')continue
    const key=h.kind==='local'?'local':h.kind==='environment'?'runtime:'+encodeURIComponent(h.id):h.kind==='ssh'?'ssh:'+encodeURIComponent(h.id):null
    const name=h.kind==='local'?h.machineName:h.name
    if(key && typeof name==='string' && name.trim()) labels[key]=name.trim().slice(0,100)
  }
  return labels
}
async function runtimeInfo(exe) {
  const cli=path.join(path.dirname(exe),'resources','bin','orca.exe')
  const env={...process.env}
  for (const name of ['ORCA_ENVIRONMENT','ORCA_PAIRING_CODE','ORCA_TERMINAL_HANDLE','ORCA_AGENT_SESSION_ID','ELECTRON_RUN_AS_NODE']) delete env[name]
  const run=args=>new Promise(resolve=>{
    execFile(cli,args,{windowsHide:true,timeout:6000,maxBuffer:1024*1024,env},(error,s)=>resolve(error?'':s.trim()))
  })
  const [build,hosts]=await Promise.all([run(['--version']),run(['host','list','--json'])])
  const version=/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(build)?build:''
  let labels={}
  try {labels=hostLabels(JSON.parse(hosts).result.hosts)} catch {}
  return {version,labels}
}
module.exports={hostLabels,runtimeInfo}
