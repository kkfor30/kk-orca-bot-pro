import path from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {sessionGate,temporary}=require('./session-gate.cjs')
const {version}=require('./orca-plugin.json')

let dispose
export default function activate(orca) {
  dispose?.()
  const messages={
    direct: '当前从官方入口启动。下次使用配套入口即可启用分组。',
    waiting:'正在识别 Bots 左栏。',
    native:'已检测到原生文件夹，保留 Orca 的列表。',
    occupied:'检测到已有分组，避免重复加载。',
    incompatible:'当前 Bots 列表结构不兼容，保留原列表。分类数据未删除。',
    render:'渲染检查失败，已撤下本窗口分组。重新加载窗口后再检查。',
    layout:'本机布局不可读，已保留原始数据。请检查分类备份。',
    busy:'分组状态文件暂时不可用，正在重试。',
    missing:'找不到兼容的 Bots 列表，请检查是否已展开或已有原生分组。',
    failed:'配套组件已断开，保存任务后可重新打开 Orca。',
    active:'左侧分组已启用。',
    searching:'正在搜索，清空搜索后恢复分类。',
    mismatch:'插件和配套组件版本不同，请安装同一套版本。',
    standalone:'当前使用独立启动器。要用插件开关，请改用配套入口。'
  }
  let gate, timer, unregister, ever=false, stopped=false, last='',lastWrite=0
  const refresh = (force=false)=>{
    if (stopped) return
    let state=ever ? 'failed' : 'direct'
    try {
      const owner=gate?.owner()
      if (owner) {
        ever=true
        if (owner.mode!=='plugin') state='standalone'
        else if(owner.version!==version) state='mismatch'
        else {
          const next=gate.register(owner,process.pid,version)
          if (next) {
            unregister=next
            lastWrite=Date.now()
            state=Object.hasOwn(messages,owner.status)?owner.status:'waiting'
          } else state='failed'
        }
      }
    }catch(error){
      if(temporary(error)){
        if(!force && unregister && Math.abs(Date.now()-lastWrite)<3100)return
        state='busy'
      }else state='failed'
    }
    if (state==='failed'||state==='direct'||state==='mismatch'||state==='standalone') {
      unregister?.()
      unregister=undefined
    }
    if (state===last&&!force)return
    last=state
    const normal=state==='active'||state==='searching'
    const text=normal?'左栏分组':state==='waiting'?'正在等待左栏':state==='busy'?'分组重试中':'分组已暂停'
    return orca.host.call('statusBar.update',{id:'state',visible:!normal,text,tooltip:messages[state]}).catch(()=>{last=''})
  }
  orca.commands.register('check',()=>refresh(true))
  dispose=()=>{stopped=true;clearInterval(timer);unregister?.()}
  try {
    const profile=process.env.ORCA_USER_DATA_PATH || path.join(process.env.APPDATA,'orca')
    gate=sessionGate(profile,process.ppid)
  }catch{}
  timer=setInterval(refresh,2000)
  timer.unref()
  return refresh()
}
export function deactivate() {
  dispose?.()
  dispose=undefined
}
