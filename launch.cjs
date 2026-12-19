'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {OrcaWindow, EXE} = require('./src/windows.cjs')
const {sessionGate, running} = require('./plugin/session-gate.cjs')
const {runtimeInfo} = require('./src/runtime-info.cjs')
const {sidebar}=require('./src/sidebar.cjs')
const {version}=require('./package.json')
const [flag,mode,host]=process.argv.slice(2)
function channel(fd,stream){
  if(stream.isTTY)return 'tty'
  try{
    const kind=fs.fstatSync(fd).mode & 0xf000
    return kind===0x1000?'pipe':kind===0x2000?'char':'other'
  }catch{return 'unavailable'}
}
const input=channel(0,process.stdin), output=channel(1,process.stdout)
if(flag==='--check-pipes'){
  if(input!=='pipe'||output!=='pipe')process.exit(11)
  const nonce=Buffer.alloc(16)
  let size=0
  while(size<nonce.length){
    const n=fs.readSync(0,nonce,size,nonce.length-size,null)
    if(!n)process.exit(13)
    size+=n
  }
  fs.writeSync(1,nonce.map(b=>b^0x5a))
  process.exit(0)
}
const pid=Number(host)
const root=process.env.ORCA_USER_DATA_PATH
const invalid=flag!=='--managed'||!['plugin','standalone'].includes(mode)?'入口参数':
  !running(pid)?'桌面进程':!root||!path.isAbsolute(root)?'资料目录':
  input!=='pipe'||output!=='pipe'?'管道句柄 in='+input+' out='+output:''
if (invalid) {
  if(flag==='--managed')log('初始化检查未通过，'+invalid)
  process.stderr.write('请使用配套 Windows 启动器。\n')
  process.exit(2)
}
function log(message){
  try{fs.appendFileSync(path.join(__dirname,'last-start.log'),new Date().toISOString()+'  '+message+'\r\n')}catch{}
}
const gate=sessionGate(root,pid)
log('控制器通信检查通过 in='+input+' out='+output)
const owner={pid,supervisor:process.pid,mode,version,session:crypto.randomBytes(24).toString('hex')}
const client=new OrcaWindow()
const updates=mode==='standalone' && process.env.KK_SIDEBAR_NO_UPDATE!=='1' ? require('./src/updates.cjs') : null
const service=updates?.updater({
  root:path.basename(path.dirname(__dirname))===updates.cache ? path.resolve(__dirname,'../..') : __dirname,
  current:version, log, notify:update=>{info={...info,update}}
})
const ui=sidebar(client,log,requested=>service?.download(requested))
// The CLI supplies display metadata only. Identity is established by the
// inherited pipe, the live profile PID and (in plugin mode) its valid ticket.
let info={version:'',labels:{}}, loading=false, retry=0, last='', published=0
let changedAt=0, notified=false
const reasons={
  native:'已识别原生文件夹，保留原列表。',
  occupied:'已有其他分组实例，不重复加载。',
  incompatible:'Bots 列表结构不兼容，保留原列表。',
  layout:'本机分类数据不可读，已保留原始布局。',
  render:'分组渲染检查失败，本窗口已恢复原列表。重新加载窗口后再检查。',
  missing:'工作台暂不可识别，保留原界面。'
}
function stop(){
  try{gate.close(owner)}catch{}
  process.exit(0)
}
client.once('done',stop)
process.once('exit',()=>{try{gate.close(owner)}catch{}})
function tick(){
  if (!running(pid)||client.closed) return stop()
  let state='waiting',grant=false,scoped=false
  try{
    scoped=gate.scoped()
    if(scoped) {
      if(!info.version&&!loading&&Date.now()>retry){
        loading=true
        runtimeInfo(EXE).then(data=>{
          if(data.version || (!retry && Object.keys(data.labels).length))info={...info,...data}
          if(data.version)log('Orca '+data.version+' / '+mode+' / '+version)
        }).catch(()=>{}).finally(()=>{loading=false;retry=Date.now()+(retry?60000:4500)})
      }
      grant=mode==='standalone'||gate.granted(owner,version)
    } else if(published||last==='unscoped') state='unscoped'
  }catch {state='failed'}
  const uiState=ui.update(grant,info)
  if(grant && uiState==='active')void service?.poll()
  if(grant)state=uiState
  if(last!==state){
    if(state==='unscoped')log('本次工作台运行记录已撤下或更换，停止显示分组。')
    else if(state!=='searching' && !(last==='searching' && state==='active'))log('分组状态 '+state+(reasons[state]?'  '+reasons[state]:''))
    changedAt=Date.now()
    last=state
    published=0
  }
  // Give React time to finish remounting. The launcher only accepts these
  // fixed status codes and can show at most one non-modal Windows notice.
  if(mode==='standalone' && !notified && ['incompatible','layout','render'].includes(state) && Date.now()-changedAt>5000){
    notified=true
    process.stderr.write('OBG_PAUSED '+state+'\n')
  }
  // Publish the freshly evaluated status only. A failed write remains due.
  if(scoped && state!=='failed' && (!published || Date.now()-published>2300)){
    try{if(gate.publish(owner,state))published=Date.now()}catch{}
  }
}
// No CDP command may be sent before this marker. The launcher can recover a
// startup failure once, while the inherited pipe is still unused.
fs.writeSync(2,'OBG_READY\n')
tick()
setInterval(tick,850)
