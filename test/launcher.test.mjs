import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn, execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {createRequire} from 'node:module'
const require = createRequire(import.meta.url)

// Stands in for Orca. It never shows a window and keeps one instance per profile like the real
// app. A report from a second instance makes it quit: the record goes first, the process later.
const fake = String.raw`
using System; using System.Diagnostics; using System.IO; using System.Threading;
static class FakeOrca {
  static int Main(string[] args) {
    string dir=Environment.GetEnvironmentVariable("ORCA_USER_DATA_PATH"), quit=Path.Combine(dir,"quit");
    string pipes=Array.IndexOf(args,"--remote-debugging-pipe")<0 ? "plain" : "grouped";
    bool first;
    using (new Mutex(true,"Local\\FakeOrca."+Path.GetFileName(Path.GetDirectoryName(dir)),out first)) {
      File.AppendAllText(Path.Combine(dir,"starts.log"),(first ? "desktop " : "second ")+pipes+"\n");
      if (!first) { File.WriteAllText(quit,""); return 3; }
      string record=Path.Combine(dir,"orca-runtime.json");
      File.Delete(quit);
      File.WriteAllText(record,"{\"pid\":"+Process.GetCurrentProcess().Id+"}");
      for (int i=0; i<600 && !File.Exists(quit); i++) Thread.Sleep(50);
      File.Delete(record);
      Thread.Sleep(2000);
      return 0;
    }
  }
}`

for (const grouped of [true, false]) test((grouped ? '从分组入口' : '从官方入口') + '打开的 Orca 正在退出时点击图标，接手的新进程带分组', {
  skip: process.platform !== 'win32', timeout: 90000
}, async t => {
  const base = fs.realpathSync.native(os.tmpdir())
  const tmp = fs.mkdtempSync(path.join(base, 'orca-launcher-'))
  const app = path.join(tmp, 'app'), profile = path.join(tmp, 'profile'), orca = path.join(tmp, 'fake', 'Orca.exe')
  for (const dir of [app, profile, path.join(tmp, 'fake', 'resources')]) fs.mkdirSync(dir, {recursive: true})
  fs.writeFileSync(path.join(tmp, 'fake', 'resources', 'app.asar'), '')
  fs.writeFileSync(path.join(tmp, 'fake.cs'), fake)
  require('../installer/build.cjs').buildApp(app)
  execFileSync(path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
    ['/nologo', '/target:winexe', '/out:' + orca, path.join(tmp, 'fake.cs')], {windowsHide: true})
  const env = {...process.env, ORCA_GROUPS_EXE: orca, ORCA_USER_DATA_PATH: profile, KK_SIDEBAR_NO_UPDATE: '1'}
  const launchers = []
  const open = file => {
    const child = spawn(file, {env, stdio: 'ignore'})
    launchers.push(child)
    return new Promise(resolve => child.once('exit', resolve))
  }
  const starts = () => {
    try { return fs.readFileSync(path.join(profile, 'starts.log'), 'utf8').trim().split('\n') } catch { return [] }
  }
  const until = async (check, what) => {
    for (let i = 0; i < 400; i++) {
      if (check()) return
      await delay(50)
    }
    assert.fail('等待超时  ' + what + '  ' + JSON.stringify(starts()))
  }
  t.after(async () => {
    fs.writeFileSync(path.join(profile, 'quit'), '')
    for (const child of launchers) child.kill()
    await delay(500)
    fs.rmSync(tmp, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
  })

  const launcher = path.join(app, 'OrcaGroups.exe')
  const first = open(grouped ? launcher : orca)
  await until(() => fs.existsSync(path.join(profile, 'orca-runtime.json')), '首次启动')
  const second = open(launcher)
  await until(() => starts().filter(line => line.startsWith('desktop')).length === 2, '新进程接手')
  assert.equal(await first, 0)
  const [before, ...after] = starts()
  assert.equal(before, grouped ? 'desktop grouped' : 'desktop plain')
  assert.equal(after.pop(), 'desktop grouped')
  assert.ok(after.length && after.every(line => line === 'second grouped'), JSON.stringify(after))
  // A normal quit ends the second launcher as well. It must not open Orca again.
  const total = starts().length
  fs.writeFileSync(path.join(profile, 'quit'), '')
  assert.equal(await second, 0)
  assert.equal(starts().length, total)
})
