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
// A file named restart makes it restart itself like Orca 1.4.315. The copy gets the same
// arguments and then crashes or, with the content "stuck", holds the profile and ignores everyone.
const fake = String.raw`
using System; using System.Diagnostics; using System.IO; using System.Threading;
static class FakeOrca {
  static int Main(string[] args) {
    string dir=Environment.GetEnvironmentVariable("ORCA_USER_DATA_PATH"), quit=Path.Combine(dir,"quit");
    string copy=Environment.GetEnvironmentVariable("FAKE_COPY"), restart=Path.Combine(dir,"restart"), stuck=Path.Combine(dir,"stuck");
    if (args.Length>0 && args[0]=="--type=relauncher") {
      try { Process.GetProcessById(int.Parse(args[1])).WaitForExit(); } catch (ArgumentException) {}
      Process.Start(Again(string.Join(" ",args,3,args.Length-3),args[2]));
      return 0;
    }
    string pipes=Array.IndexOf(args,"--remote-debugging-pipe")<0 ? "plain" : "grouped";
    bool first;
    using (new Mutex(true,"Local\\FakeOrca."+dir.Replace('\\','/'),out first)) {
      File.AppendAllText(Path.Combine(dir,"starts.log"),(copy!=null ? "copy " : first ? "desktop " : "second ")+pipes+"\n");
      if (copy=="crash") return 1;
      if (copy=="stuck") {
        File.WriteAllText(stuck,"");
        for (int i=0; i<1200 && !File.Exists(quit); i++) Thread.Sleep(50);
        return 0;
      }
      if (!first && File.Exists(stuck)) return 3;
      if (first) File.Delete(stuck);
      if (!first) { File.WriteAllText(quit,""); return 3; }
      string record=Path.Combine(dir,"orca-runtime.json");
      File.Delete(quit);
      File.WriteAllText(record,"{\"pid\":"+Process.GetCurrentProcess().Id+"}");
      for (int i=0; i<1200 && !File.Exists(quit) && !File.Exists(restart); i++) Thread.Sleep(50);
      File.Delete(record);
      if (File.Exists(restart)) {
        int pid=Process.GetCurrentProcess().Id;
        string mode=File.ReadAllText(restart);
        File.Delete(restart);
        File.WriteAllText(Path.Combine(dir,"orca-runtime-restarting.json"),"{\"reason\":\"relaunch\",\"pid\":"+pid+
          ",\"writtenAt\":"+(DateTime.UtcNow.Ticks-621355968000000000L)/10000+"}");
        Process.Start(Again("--type=relauncher "+pid+" "+mode+" "+string.Join(" ",args),null));
        Thread.Sleep(300);
        return 0;
      }
      Thread.Sleep(2000);
      return 0;
    }
  }
  static ProcessStartInfo Again(string args, string copy) {
    var info=new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName,args) {UseShellExecute=false};
    if (copy!=null) info.EnvironmentVariables["FAKE_COPY"]=copy;
    return info;
  }
}`

const options = {skip: process.platform !== 'win32', timeout: 90000}
function setup(t) {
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
  const open = (file, args = [], extra) => {
    const child = spawn(file, args, {env: {...env, ...extra}, stdio: 'ignore'})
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
    // rmSync does not retry a program file that is still being released.
    await fs.promises.rm(tmp, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
  })

  return {profile, orca, launcher: path.join(app, 'OrcaGroups.exe'), open, starts, until}
}

for (const grouped of [true, false]) test((grouped ? '从分组入口' : '从官方入口') + '打开的 Orca 正在退出时点击图标，接手的新进程带分组', options, async t => {
  const {profile, orca, launcher, open, starts, until} = setup(t)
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

for (const mode of ['crash', 'stuck']) test('在 Orca 内重启后自动恢复分组，替代进程' + (mode === 'crash' ? '崩溃' : '卡住') + '也不影响', options, async t => {
  const {profile, launcher, open, starts, until} = setup(t)
  const first = open(launcher)
  await until(() => fs.existsSync(path.join(profile, 'orca-runtime.json')), '首次启动')
  fs.writeFileSync(path.join(profile, 'restart'), mode)
  await until(() => starts().filter(line => line === 'desktop grouped').length === 2, '重启后恢复')
  assert.equal(await first, 0)
  await until(() => fs.existsSync(path.join(profile, 'orca-runtime.json')), '登记')
  assert.equal(starts().includes('second grouped'), false)
})
test('上次留下没有窗口的进程时，再点图标会清掉它并重新打开', options, async t => {
  const {profile, orca, launcher, open, starts, until} = setup(t)
  const left = open(orca, ['--remote-debugging-pipe', '--remote-debugging-io-pipes=11,12', '--user-data-dir=' + profile], {FAKE_COPY: 'stuck'})
  // Same start of the path, different profile: not ours to end.
  const other = profile + ' 2'
  fs.mkdirSync(other)
  let gone = false
  open(orca, ['--remote-debugging-pipe', '--remote-debugging-io-pipes=11,12', '--user-data-dir=' + other], {FAKE_COPY: 'stuck', ORCA_USER_DATA_PATH: other}).then(() => { gone = true })
  await until(() => fs.existsSync(path.join(profile, 'stuck')) && fs.existsSync(path.join(other, 'stuck')), '残留进程')
  open(launcher)
  await until(() => starts().includes('desktop grouped'), '清理后启动')
  await until(() => fs.existsSync(path.join(profile, 'orca-runtime.json')), '登记')
  await left
  assert.equal(gone, false)
})
