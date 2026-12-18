'use strict'
// Only the private, inherited stdin/stdout pair from StartOrca.cs is used.
const path = require('node:path')
const { fileURLToPath } = require('node:url')
const { EventEmitter } = require('node:events')
const { StringDecoder } = require('node:string_decoder')
const EXE = process.env.ORCA_GROUPS_EXE || path.join(process.env.LOCALAPPDATA, 'Programs', 'orca', 'Orca.exe')
if (!path.isAbsolute(EXE) || path.basename(EXE).toLowerCase() !== 'orca.exe') {
  throw Error('ORCA_GROUPS_EXE 须指向本机官方 Orca.exe 的绝对路径')
}
const ROOT = path.dirname(EXE)
const HOME = path.join(ROOT, 'resources', 'app.asar', 'out', 'renderer', 'index.html')
const UNPACKED = HOME.replace('app.asar', 'app.asar.unpacked')
const isHome = input => {
  try {
    const url = new URL(input)
    if (url.protocol !== 'file:' || url.host) return false
    url.search = ''; url.hash = ''
    const file = path.normalize(fileURLToPath(url)).toLowerCase()
    return file === HOME.toLowerCase() || file === UNPACKED.toLowerCase()
  } catch { return false }
}
class OrcaWindow extends EventEmitter {
  constructor() {
    super()
    if (process.argv[2] !== '--managed' || process.stdin.isTTY || process.stdout.isTTY) {
      throw Error('请从配套启动器打开')
    }
    this.pending = new Map()
    this.seq = 0
    const decoder = new StringDecoder('utf8')
    let body = ''
    process.stdin.on('data', bytes => {
      body += decoder.write(bytes)
      for (let i; (i = body.indexOf('\0')) !== -1;) {
        const line = body.slice(0,i)
        body = body.slice(i+1)
        if (!line) continue
        let packet
        try { packet = JSON.parse(line) } catch { continue }
        if (packet.id) {
          const promise = this.pending.get(packet.id)
          if (!promise) continue
          clearTimeout(promise.timer)
          this.pending.delete(packet.id)
          if (packet.error) promise.reject(Error('管道命令未完成 ' + promise.name + ' (' + packet.error.code + ')'))
          else promise.resolve(packet.result)
        } else if (packet.method) this.emit(packet.method,packet.params,packet.sessionId)
      }
    })
    process.stdin.on('error',()=>this.finish())
    process.stdin.on('end',()=>this.finish())
    process.stdout.on('error',()=>this.finish())
  }
  finish() {
    if (this.closed) return
    this.closed = true
    for (const item of this.pending.values()) {
      clearTimeout(item.timer)
      item.reject(Error('本次连接已结束'))
    }
    this.pending.clear()
    this.emit('done')
  }
  send(name, params={}, sessionId) {
    if (this.closed) return Promise.reject(Error('Orca 没有连接'))
    const id = ++this.seq
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        this.pending.delete(id)
        reject(Error('等待超时 ' + name))
      },6500)
      this.pending.set(id,{name,resolve,reject,timer})
      process.stdout.write(JSON.stringify({id,method:name,params,sessionId})+'\0')
    })
  }
}
module.exports={OrcaWindow, EXE, isHome}
