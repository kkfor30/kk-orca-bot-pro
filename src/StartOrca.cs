using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Collections.Generic;

[assembly: AssemblyTitle("kk OrcaBot Pro for Windows")]
[assembly: AssemblyDescription("Windows community sidebar launcher")]
[assembly: AssemblyVersion("1.0.0.5")]

internal static class StartOrca {
  static readonly string Folder = AppDomain.CurrentDomain.BaseDirectory;
  static readonly DirectoryInfo Parent = new DirectoryInfo(Folder).Parent;
  static bool UpdatedCopy {
    get { return Parent != null && Parent.Name == ".sidebar-updates" && Parent.Parent != null; }
  }
  static readonly string Profile = Environment.GetEnvironmentVariable("ORCA_USER_DATA_PATH") ??
      Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "orca");

  static int Notice(string message, bool quiet) {
    if (!quiet) MessageBox.Show(message, "kk OrcaBot Pro", MessageBoxButtons.OK, MessageBoxIcon.Information);
    return 1;
  }

  static string FindNode() {
    var home = UpdatedCopy ? Parent.Parent : new DirectoryInfo(Folder);
    string packaged = Path.Combine(home.FullName,"runtime","node.exe");
    if (File.Exists(packaged)) return packaged;
    foreach (string part in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
      try {
        string dir = Environment.ExpandEnvironmentVariables(part.Trim().Trim('"'));
        if (!Path.IsPathRooted(dir) || dir.Length < 3 || dir[1] != ':' || dir[2] != '\\' && dir[2] != '/') continue;
        string file = Path.Combine(dir, "node.exe");
        if (File.Exists(file) && FileVersionInfo.GetVersionInfo(file).FileMajorPart >= 22) return file;
      } catch (ArgumentException) {} catch (IOException) {} catch (UnauthorizedAccessException) {}
    }
    // Tools such as fnm add Node.js to their own terminals only. The install record names the one it ran on.
    try {
      string saved = ReadState(Path.Combine(home.Parent.FullName,"install.json"))["node"] as string;
      if (Path.IsPathRooted(saved) && File.Exists(saved) && FileVersionInfo.GetVersionInfo(saved).FileMajorPart >= 22) return saved;
    } catch (Exception) {} // Portable folder, or a record from an older version.
    return null;
  }

  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);

  enum Desktop { Closed, Hidden, Open }
  // Only the app recorded in this profile may be focused. Never pick the first Orca.exe.
  static Desktop FindDesktop(string exe) {
    try {
      var state=ReadState("orca-runtime.json");
      using (var app=Process.GetProcessById(Convert.ToInt32(state["pid"]))) {
        if (app.HasExited || !String.Equals(app.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase)) return Desktop.Closed;
        // There is no window while Orca starts, quits or sits in the tray. Give the first two a moment.
        for (int i=0;;i++) {
          var window=app.MainWindowHandle;
          if (window!=IntPtr.Zero) {
            if (IsIconic(window)) ShowWindowAsync(window,9);
            SetForegroundWindow(window);
            return Desktop.Open;
          }
          if (i==10) return Desktop.Hidden;
          if (app.WaitForExit(100)) return Desktop.Closed;
          app.Refresh();
        }
      }
    } catch (Exception) { return Desktop.Closed; }
  }
  static bool Acquire(Mutex mutex) {
    try { return mutex.WaitOne(1500); }
    catch(AbandonedMutexException) { return true; }
  }

  [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError=true)]
  static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);

  static void Share(IntPtr handle,bool inheritable) {
    if(!SetHandleInformation(handle,1,inheritable?1u:0u))throw new System.ComponentModel.Win32Exception();
  }
  // Pass all three handles in the child's own startup information. Never change
  // the launcher's standard streams or inherit the terminal of a shortcut.
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  struct StartupInfoEx {
    public int size;
    public IntPtr reserved, desktop, title;
    public int x,y,width,height,columns,rows,fill,flags;
    public short show, reservedBytes;
    public IntPtr reservedData,input,output,error,attributes;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct ChildHandles { public IntPtr process, thread; public int pid, tid; }
  [DllImport("kernel32.dll",SetLastError=true)]
  static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
  [DllImport("kernel32.dll",SetLastError=true)]
  static extern bool UpdateProcThreadAttribute(IntPtr list,int flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
  [DllImport("kernel32.dll")]
  static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true,ExactSpelling=true)]
  static extern bool CreateProcessW(string app,System.Text.StringBuilder command,
    IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr environment,
    string cwd,ref StartupInfoEx startup,out ChildHandles child);
  [DllImport("kernel32.dll",SetLastError=true)]
  static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
  [DllImport("kernel32.dll",SetLastError=true)]
  static extern bool GetExitCodeProcess(IntPtr handle,out int result);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern uint GetFileType(IntPtr handle);

  static IntPtr LaunchNode(ProcessStartInfo info, IntPtr input, IntPtr output, IntPtr error) {
    const int UseStdHandles=0x100, HandleList=0x20002;
    const uint Detached=0x8, UnicodeEnvironment=0x400, ExtendedStartupInfo=0x80000;
    var handles=new[]{input,output,error};
    foreach (IntPtr handle in handles)
      if(GetFileType(handle)!=3)throw new IOException("Expected a pipe.");
    var vars=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    foreach(string key in info.EnvironmentVariables.Keys)vars[key]=info.EnvironmentVariables[key];
    var env=new System.Text.StringBuilder();
    foreach(var item in vars)env.Append(item.Key).Append('=').Append(item.Value).Append('\0');
    var command=new System.Text.StringBuilder("\""+info.FileName+"\" "+info.Arguments);
    IntPtr size=IntPtr.Zero,list=IntPtr.Zero,values=IntPtr.Zero,block=IntPtr.Zero;
    bool initialized=false;
    try {
      InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);
      if(size==IntPtr.Zero)throw new System.ComponentModel.Win32Exception();
      list=Marshal.AllocHGlobal(size);
      initialized=InitializeProcThreadAttributeList(list,1,0,ref size);
      if(!initialized)throw new System.ComponentModel.Win32Exception();
      values=Marshal.AllocHGlobal(handles.Length*IntPtr.Size);
      Marshal.Copy(handles,0,values,handles.Length);
      if(!UpdateProcThreadAttribute(list,0,(IntPtr)HandleList,values,(IntPtr)(handles.Length*IntPtr.Size),
           IntPtr.Zero,IntPtr.Zero))throw new System.ComponentModel.Win32Exception();
      var startup=new StartupInfoEx {
        size=Marshal.SizeOf(typeof(StartupInfoEx)),flags=UseStdHandles,
        input=input,output=output,error=error,attributes=list
      };
      // StringToHGlobalUni adds the final NUL after the last KEY=value\0.
      block=Marshal.StringToHGlobalUni(env.ToString());
      ChildHandles child;
      Share(input,true);
      Share(output,true);
      if(!CreateProcessW(info.FileName,command,IntPtr.Zero,IntPtr.Zero,true,
          Detached|UnicodeEnvironment|ExtendedStartupInfo,block,info.WorkingDirectory,ref startup,out child))
        throw new System.ComponentModel.Win32Exception();
      CloseHandle(child.thread);
      return child.process;
    } finally {
      SetHandleInformation(input,1,0);
      SetHandleInformation(output,1,0);
      if(initialized)DeleteProcThreadAttributeList(list);
      if(list!=IntPtr.Zero)Marshal.FreeHGlobal(list);
      if(values!=IntPtr.Zero)Marshal.FreeHGlobal(values);
      if(block!=IntPtr.Zero)Marshal.FreeHGlobal(block);
    }
  }
  static void SidebarStatus(string line) {
    string text;
    switch(line) {
      case "OBG_PAUSED old": text="左栏工具需要 Orca 1.4.315 或更新版本，更新 Orca 后会自动显示。"; break;
      case "OBG_PAUSED incompatible": text="Bots 列表结构有变化，暂时保留原列表。"; break;
      case "OBG_PAUSED layout": text="未能完整读取 Orca 的文件夹，已保留原始布局。"; break;
      case "OBG_PAUSED render": text="左栏工具显示异常，已恢复原列表。重新加载窗口后会再检查。"; break;
      default: return;
    }
    // No modal dialog and no dependency on the workbench DOM for errors.
    ThreadPool.QueueUserWorkItem(delegate {
      try {
        using (var icon=new NotifyIcon()) {
          icon.Icon=System.Drawing.SystemIcons.Information;
          icon.Text="Orca 左栏工具";
          icon.Visible=true;
          icon.ShowBalloonTip(5000,"Orca 左栏工具已暂停",text,ToolTipIcon.Info);
          Thread.Sleep(7500);
        }
      } catch (Exception) { /* Startup log remains available if notifications are disabled. */ }
    });
  }
  static int Controller(ProcessStartInfo info, AnonymousPipeServerStream fromDesktop,
      AnonymousPipeServerStream toDesktop, Action<string> onStatus, bool check) {
    using(var errors=new AnonymousPipeServerStream(PipeDirection.In,HandleInheritability.Inheritable)){
      var native=LaunchNode(info, fromDesktop.SafePipeHandle.DangerousGetHandle(),
        toDesktop.SafePipeHandle.DangerousGetHandle(), errors.ClientSafePipeHandle.DangerousGetHandle());
      try {
        errors.DisposeLocalCopyOfClientHandle();
        var statuses=System.Threading.Tasks.Task.Run(delegate {
          try {
            using(var reader=new StreamReader(errors)){
              string line;
              while((line=reader.ReadLine())!=null) onStatus(line);
            }
          } catch(IOException) {} catch(ObjectDisposedException) {}
        });
        uint result=WaitForSingleObject(native,check?10000u:UInt32.MaxValue);
        if(result==258 && check)return 12;
        if(result!=0)throw new System.ComponentModel.Win32Exception();
        int code;
        if(!GetExitCodeProcess(native,out code))throw new System.ComponentModel.Win32Exception();
        if(!statuses.Wait(1500))onStatus("OBG_READY"); // uncertain handoff: never start a second reader
        return code;
      } finally { CloseHandle(native); }
    }
  }
  static ProcessStartInfo NodeInfo(string exe,string node,string args) {
    var info=new ProcessStartInfo(node,"\""+Path.Combine(Folder,"launch.cjs")+"\" "+args) {
      UseShellExecute=false,WorkingDirectory=Folder
    };
    CleanEnvironment(info);
    info.EnvironmentVariables["ORCA_GROUPS_EXE"]=exe;
    info.EnvironmentVariables["ORCA_USER_DATA_PATH"]=Profile;
    return info;
  }
  // Test the same server ends and child process path without launching Orca.
  static int CheckPipes(string exe,string node) {
    using(var from=new AnonymousPipeServerStream(PipeDirection.In,HandleInheritability.Inheritable))
    using(var to=new AnonymousPipeServerStream(PipeDirection.Out,HandleInheritability.Inheritable))
    using(var writer=new AnonymousPipeClientStream(PipeDirection.Out,from.ClientSafePipeHandle))
    using(var reader=new AnonymousPipeClientStream(PipeDirection.In,to.ClientSafePipeHandle)){
      byte[] nonce=Guid.NewGuid().ToByteArray();
      writer.Write(nonce,0,nonce.Length);
      var info=NodeInfo(exe,node,"--check-pipes");
      int code=Controller(info,from,to,delegate(string s){},true);
      if(code!=0)return code;
      to.Dispose();
      foreach(byte b in nonce)if(reader.ReadByte()!=(b^0x5a))return 13;
      return 0;
    }
  }
  static void CleanEnvironment(ProcessStartInfo info) {
    foreach (string key in new[]{"ELECTRON_RUN_AS_NODE","NODE_OPTIONS","NODE_INSPECT_RESUME_ON_START","NODE_PATH"})
      info.EnvironmentVariables.Remove(key);
  }
  static void Record(string message) {
    try { File.AppendAllText(Path.Combine(Folder,"last-start.log"),DateTime.UtcNow.ToString("o")+"  "+message+"\r\n"); }
    catch (IOException) {} catch (UnauthorizedAccessException) {}
  }

  static Dictionary<string,object> ReadState(string name) {
    using(var stream=new FileStream(Path.Combine(Profile,name),FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))
    using(var reader=new StreamReader(stream)) {
      return new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(reader.ReadToEnd());
    }
  }
  enum RestartCheck { No, Pending, Requested }
  // Only recover an explicit request from our own desktop, never a crash or a normal quit.
  static RestartCheck RequestedRestart(int pid, long started, long exited) {
    try {
      var request=ReadState("orca-runtime-restarting.json");
      if(request==null) return RestartCheck.Pending;
      long written=Convert.ToInt64(request["writtenAt"]);
      if (Convert.ToInt32(request["pid"])!=pid || !Object.Equals(request["reason"],"relaunch") ||
          written<started || written>exited || exited-written>15000) return RestartCheck.No;
      Dictionary<string,object> runtime;
      try { runtime=ReadState("orca-runtime.json"); }
      catch(FileNotFoundException) { return RestartCheck.Requested; } // Orca 1.4.315 removes it before it exits.
      if(runtime==null) return RestartCheck.Pending;
      return Convert.ToInt32(runtime["pid"])==pid ? RestartCheck.Requested : RestartCheck.No;
    } catch(FileNotFoundException) { return RestartCheck.No; }
      catch(DirectoryNotFoundException) { return RestartCheck.No; }
      catch(IOException) { return RestartCheck.Pending; }
      catch(UnauthorizedAccessException) { return RestartCheck.Pending; }
      catch(ArgumentException) { return RestartCheck.Pending; }
      catch(InvalidOperationException) { return RestartCheck.Pending; }
      catch(KeyNotFoundException) { return RestartCheck.Pending; }
      catch(Exception) { return RestartCheck.No; }
  }
  static long Millis(DateTime time) {
    return (time.ToUniversalTime().Ticks-621355968000000000L)/TimeSpan.TicksPerMillisecond;
  }
  // null when the record cannot be read right now.
  static bool? Registered(int pid) {
    try { return Convert.ToInt32(ReadState("orca-runtime.json")["pid"])==pid; }
    catch (FileNotFoundException) { return false; }
    catch (DirectoryNotFoundException) { return false; }
    catch (Exception) { return null; }
  }
  static bool OwnProfile(int pid) { return Registered(pid)==true; }
  const string Pipes="--remote-debugging-io-pipes=";
  [DllImport("ntdll.dll")]
  static extern int NtQueryInformationProcess(IntPtr process,int kind,IntPtr data,int size,out int needed);
  [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
  static extern IntPtr CommandLineToArgvW(string line,out int count);
  static string[] Arguments(Process app) {
    string line=CommandLine(app);
    int count=0;
    IntPtr list=line=="" ? IntPtr.Zero : CommandLineToArgvW(line,out count);
    if (list==IntPtr.Zero) return new string[0];
    try {
      var args=new string[count];
      for (int i=0;i<count;i++) args[i]=Marshal.PtrToStringUni(Marshal.ReadIntPtr(list,i*IntPtr.Size));
      return args;
    } finally { Marshal.FreeHGlobal(list); }
  }
  static string CommandLine(Process app) {
    const int size=70000;
    IntPtr data=Marshal.AllocHGlobal(size);
    try {
      int needed;
      if(NtQueryInformationProcess(app.Handle,60,data,size,out needed)!=0) return "";
      return Marshal.PtrToStringUni(Marshal.ReadIntPtr(data,IntPtr.Size),(ushort)Marshal.ReadInt16(data)/2);
    } finally { Marshal.FreeHGlobal(data); }
  }
  // An Orca of this profile that was started with these pipe numbers, or with any if empty.
  static Process FindPiped(string exe, string pipes, bool relauncher) {
    Process found=null;
    const string folder="--user-data-dir=";
    string custom=Environment.GetEnvironmentVariable("ORCA_USER_DATA_PATH");
    foreach (var app in Process.GetProcessesByName("Orca")) {
      try {
        var args=found==null ? Arguments(app) : new string[0];
        string dir=Array.Find(args,a=>a.StartsWith(folder)), type=Array.Find(args,a=>a.StartsWith("--type="));
        bool profile=String.IsNullOrEmpty(custom) ? dir==null
          : dir!=null && String.Equals(dir.Substring(folder.Length).TrimEnd('\\'),Path.GetFullPath(Profile).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);
        if (profile && Array.Exists(args,a=>pipes=="" ? a.StartsWith(Pipes) : a==Pipes+pipes) &&
            type==(relauncher ? "--type=relauncher" : null) &&
            String.Equals(app.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase)) {
          found=app;
          continue;
        }
      } catch (Exception) {} // Already gone, or not ours to read.
      app.Dispose();
    }
    return found;
  }
  // Never ends an Orca that has shown a window or registered itself, or might have.
  static bool EndWindowless(Process app) {
    try {
      bool? registered=Registered(app.Id);
      for (int i=0; registered==null && i<20; i++) {
        Thread.Sleep(100);
        registered=Registered(app.Id);
      }
      app.Refresh();
      if (app.MainWindowHandle!=IntPtr.Zero || registered!=false) return false;
      app.Kill();
    } catch (Exception) {} // It may have exited by itself.
    // Windows can need more than five seconds to remove a crashing copy on a busy computer.
    try { return app.WaitForExit(20000); } catch (Exception) { return false; }
  }
  // Orca restarts by starting a copy with the same arguments. The pipe numbers in them mean
  // nothing to the copy: it crashes, or keeps the profile without ever showing a window.
  static bool EndCopy(string exe, string pipes) {
    for (int i=0, quiet=0; i<60 && quiet<3; i++) {
      using (var copy=FindPiped(exe,pipes,false)) if (copy!=null) return EndWindowless(copy);
      using (var relauncher=FindPiped(exe,pipes,true)) quiet=relauncher==null ? quiet+1 : 0;
      Thread.Sleep(100);
    }
    return true;
  }
  // A copy left behind by a launcher that has gone. No launcher is waiting for it, because
  // this one holds the mutex. Give it time in case it is only slow.
  static bool EndLeftover(string exe) {
    using (var app=FindPiped(exe,"",false)) {
      if (app==null) return false;
      try {
        double left=10000-(DateTime.Now-app.StartTime).TotalMilliseconds;
        if (left>0 && app.WaitForExit((int)Math.Min(left,10000))) return true;
      } catch (Exception) { return false; }
      return EndWindowless(app);
    }
  }
  // Start over from the original entry, so a restart also picks up a downloaded update.
  static void Reopen() {
    string own=Assembly.GetExecutingAssembly().Location;
    string entry=UpdatedCopy ? Path.Combine(Parent.Parent.FullName,"OrcaGroups.exe") : own;
    if (!File.Exists(entry)) entry=own;
    var info=new ProcessStartInfo(entry) { UseShellExecute=false, WorkingDirectory=Path.GetDirectoryName(entry) };
    CleanEnvironment(info);
    using (Process.Start(info)) {}
  }
  static void RunController(Process desktop, string exe, string node,
        AnonymousPipeServerStream fromDesktop, AnonymousPipeServerStream toDesktop, Action onOwned) {
    // Windows can still be handing off the previous instance's profile.
    // Keep both pipe ends alive while the newly started desktop registers.
    for (int i=0; i<80 && !OwnProfile(desktop.Id); i++) {
      if (desktop.WaitForExit(100)) return; // Handed over to the running instance, or failed to start.
    }
    onOwned();
    for (int attempt=1; attempt<=2 && !desktop.HasExited; attempt++) {
      int ready=0;
      string reason;
      try {
        var info=NodeInfo(exe,node,"--managed "+desktop.Id);
        int code=Controller(info,fromDesktop,toDesktop,delegate(string line){
          if(line=="OBG_READY") Interlocked.Exchange(ref ready,1);
          else SidebarStatus(line);
        },false);
        reason="退出码 "+code;
      } catch (Exception e) {
        Record("控制器启动异常，保持 Orca 运行。"+e.GetType().Name);
        return;
      }
      if (desktop.HasExited) return;
      // Never attach a replacement reader to an active or partially consumed
      // CDP stream. The ready marker precedes all protocol traffic.
      if (Interlocked.CompareExchange(ref ready,0,0)!=0) {
        if(!desktop.WaitForExit(1200))Record("控制器运行中退出，"+reason);
        return;
      }
      Record("控制器第 "+attempt+" 次初始化提前结束，"+reason);
      if (attempt!=1 || desktop.WaitForExit(1200) || !OwnProfile(desktop.Id)) return;
      Record("已核对本次 Orca 进程，重试一次初始化。");
    }
  }
  static ProcessStartInfo DesktopInfo(string exe, string args) {
    if (!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("ORCA_USER_DATA_PATH")))
      args += " --user-data-dir=\""+Path.GetFullPath(Profile).TrimEnd('\\')+"\"";
    var info=new ProcessStartInfo(exe,args) {
      UseShellExecute=false, CreateNoWindow=true, WorkingDirectory=Path.GetDirectoryName(exe)
    };
    CleanEnvironment(info);
    return info;
  }
  // Orca exits with this code after asking the running instance to show its window.
  const int HandedOver=3;
  enum Session { Ended, HandedOver, Restart }
  static Session Launch(string exe, string node, Action onOwned) {
    string bundle=Path.Combine(Path.GetDirectoryName(exe),@"resources\app.asar");
    var original=File.GetLastWriteTimeUtc(bundle);
    // The desktop gets only the client ends. The launcher keeps both server ends while
    // the controller has its own handles. Closing either process alone cannot send EOF.
    using (var toDesktop=new AnonymousPipeServerStream(PipeDirection.Out, HandleInheritability.Inheritable))
    using (var fromDesktop=new AnonymousPipeServerStream(PipeDirection.In, HandleInheritability.Inheritable)) {
      string pipes=toDesktop.GetClientHandleAsString()+","+fromDesktop.GetClientHandleAsString();
      using (var desktop=Process.Start(DesktopInfo(exe,"--remote-debugging-pipe "+Pipes+pipes))) {
        long started=Millis(desktop.StartTime);
        toDesktop.DisposeLocalCopyOfClientHandle();
        fromDesktop.DisposeLocalCopyOfClientHandle();
        Record("启动器 "+Assembly.GetExecutingAssembly().GetName().Version+"，等待本次 Orca 登记。");
        RunController(desktop,exe,node,fromDesktop,toDesktop,onOwned);
        if (!desktop.WaitForExit(1200)) {
          Record("左栏工具已断开，保持 Orca 运行。保存任务后重启 Orca 可恢复。");
          ThreadPool.QueueUserWorkItem(delegate {
            try { fromDesktop.CopyTo(Stream.Null); } catch(Exception) {}
          });
          desktop.WaitForExit();
        }
        if (desktop.ExitCode==HandedOver) return Session.HandedOver;
        long exited=Millis(desktop.ExitTime);
        // Read failures may resolve within the handoff period. Never treat
        // an unreadable file as a restart request, even on the last check.
        for(int i=0;i<=20;i++){
          if(i>0) Thread.Sleep(500);
          var check=RequestedRestart(desktop.Id,started,exited);
          if(check==RestartCheck.Requested) break;
          if(check==RestartCheck.No) return Session.Ended;
          if(check==RestartCheck.Pending && i==20){
            Record("重启记录持续不可读，未重新启动。请手动从配套入口打开。");
            return Session.Ended;
          }
        }
        if (File.GetLastWriteTimeUtc(bundle)!=original) return Session.Ended;
        if (!EndCopy(exe,pipes)) {
          Record("Orca 已自行重新打开，未显示左栏工具。完全退出后从已设置的图标打开即可恢复。");
          return Session.Ended;
        }
        Record("Orca 请求重启，正在重新打开。");
        return Session.Restart;
      }
    }
  }

  // Only a downloaded ZIP includes the setup scripts. Installed copies, npx,
  // preflight checks and isolated profiles never prompt on startup.
  static bool HasSetup() {
    return File.Exists(Path.Combine(Folder,"Setup-Shortcuts.cmd"))
      && File.Exists(Path.Combine(Folder,@"installer\zip.cjs"))
      && String.IsNullOrEmpty(Environment.GetEnvironmentVariable("ORCA_USER_DATA_PATH"))
      && String.IsNullOrEmpty(Environment.GetEnvironmentVariable("ORCA_GROUPS_EXE"));
  }

  static int ConfigureIcons(string node, bool restore, bool explicitRequest) {
    const string title="Orca 左栏工具";
    string choice=Path.Combine(Folder,"shortcut-choice.txt");
    string question=restore
      ? "恢复原来的 Orca 快捷方式并卸载已安装的左栏工具？\n\n将还原本工具通过 ZIP 或 npx 设置的入口，保留后来改过的快捷方式、文件夹、账号和会话。请先从托盘完全退出 Orca。"
      : "以后点原来的 Orca 图标，也要显示左栏工具吗？\n\n选“是”会把启动器保存到当前用户目录，备份并设置桌面、开始菜单和已固定任务栏中的标准 Orca 快捷方式。自定义入口保留。\n\n"
        + (explicitRequest ? "选“否”取消设置。" : "选“否”仅从解压目录使用。以后可双击 Setup-Shortcuts.cmd 设置原图标。");
    var result=MessageBox.Show(question,title,restore || explicitRequest ? MessageBoxButtons.YesNo : MessageBoxButtons.YesNoCancel,
        MessageBoxIcon.Question,restore ? MessageBoxDefaultButton.Button2 : MessageBoxDefaultButton.Button1);
    if(result!=DialogResult.Yes) {
      if(result==DialogResult.No && !restore && !explicitRequest) {
        try { File.WriteAllText(choice,"portable"); } catch(IOException) {} catch(UnauthorizedAccessException) {}
        return -1; // Continue with a portable launch.
      }
      return 0;
    }
    var info=new ProcessStartInfo(node,"\""+Path.Combine(Folder,@"installer\zip.cjs")+"\" "+(restore?"uninstall":"install")) {
      WorkingDirectory=Folder, UseShellExecute=false, CreateNoWindow=true,
      RedirectStandardOutput=true, StandardOutputEncoding=System.Text.Encoding.UTF8
    };
    CleanEnvironment(info);
    using(var setup=Process.Start(info)) {
      string output=setup.StandardOutput.ReadToEnd().Trim();
      setup.WaitForExit();
      if(setup.ExitCode!=0) return Notice("快捷方式设置未完成。请检查解压目录是否完整。\n"+output,false);
      try { File.WriteAllText(choice,restore?"portable":"installed"); } catch(IOException) {} catch(UnauthorizedAccessException) {}
      if(restore || explicitRequest) {
        MessageBox.Show(output,title,MessageBoxButtons.OK,MessageBoxIcon.Information);
        return 0;
      }
      if(output.Contains("保留其他入口"))
        MessageBox.Show("已保留自定义图标。请使用本次设置的入口。\n\n"+output,title,MessageBoxButtons.OK,MessageBoxIcon.Information);
    }
    string entry=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
      @"kk-orca-bot-sidebar\app\OrcaGroups.exe");
    using(Process.Start(new ProcessStartInfo(entry) { UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(entry) })) {}
    return 0;
  }

  // The original shortcut stays put. A cold start can delegate to a verified
  // newer copy. The child alone takes the profile mutex and owns Orca.
  static bool StartUpdate(string node) {
    if(UpdatedCopy || !Directory.Exists(Path.Combine(Folder,".sidebar-updates")) ||
       Environment.GetEnvironmentVariable("KK_SIDEBAR_NO_UPDATE")=="1") return false;
    try {
      var select=new ProcessStartInfo(node,"\""+Path.Combine(Folder,@"src\updates.cjs")+"\" --choose") {
        WorkingDirectory=Folder, UseShellExecute=false, CreateNoWindow=true, RedirectStandardOutput=true
      };
      CleanEnvironment(select);
      using (var probe=Process.Start(select)) {
        if(!probe.WaitForExit(25000) || probe.ExitCode!=0) return false;
        string tag=probe.StandardOutput.ReadToEnd();
        if (!System.Text.RegularExpressions.Regex.IsMatch(tag, @"\Av\d{1,8}\.\d{1,8}\.\d{1,8}(-beta\.\d{1,8})?\z")) return false;
        string dir=Path.Combine(Folder,".sidebar-updates",tag);
        var info=new ProcessStartInfo(Path.Combine(dir,"OrcaGroups.exe")) { WorkingDirectory=dir, UseShellExecute=false };
        CleanEnvironment(info);
        using (var child=Process.Start(info)) { return child!=null; }
      }
    } catch(Exception) { return false; }
  }

  [STAThread]
  static int Main(string[] args) {
    bool check=args.Length==1 && args[0]=="--check";
    try {
      bool setup=args.Length==1 && args[0]=="--setup";
      bool restore=args.Length==1 && args[0]=="--restore";
      if((setup || restore) && !HasSetup())
        return Notice("请在完整解压的独立版目录中运行，使用默认的 Orca 安装位置和日常资料。",false);
      if(restore) {
        string runtime=FindNode();
        if(runtime==null) return Notice("请使用包含 Node.js 的完整 ZIP。",false);
        return ConfigureIcons(runtime,true,true);
      }
      string exe=Environment.GetEnvironmentVariable("ORCA_GROUPS_EXE");
      if (String.IsNullOrWhiteSpace(exe))
        exe=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Programs\orca\Orca.exe");
      if (!Path.IsPathRooted(exe) || !String.Equals(Path.GetFileName(exe),"Orca.exe",StringComparison.OrdinalIgnoreCase)
          || !File.Exists(exe) || !File.Exists(Path.Combine(Path.GetDirectoryName(exe),@"resources\app.asar")))
        return Notice("找不到官方 Orca.exe，请检查安装位置。",check);
      exe=Path.GetFullPath(exe);
      if (!Path.IsPathRooted(Profile) || Profile.IndexOf('"')>=0) return Notice("Orca 资料目录不正确。",check);
      string node=FindNode();
      if (node==null || FileVersionInfo.GetVersionInfo(node).FileMajorPart<22)
        return Notice("请使用带运行时的完整包，或安装 Node.js 22 及以上版本。",check);
      if(!File.Exists(Path.Combine(Folder,@"src\compatibility.js")))
        return Notice("兼容检测组件缺失，请完整解压。",check);
      foreach(string file in new[]{"launch.cjs",@"dist\sidebar.js",@"src\updates.cjs",@"src\windows.cjs",@"src\sidebar.cjs",@"src\runtime-info.cjs",@"plugin\session-gate.cjs","package.json"})
        if(!File.Exists(Path.Combine(Folder,file)))return Notice("启动文件缺失，请完整解压。",check);
      if (check) return CheckPipes(exe,node);
      if(setup || (args.Length==0 && HasSetup() && !File.Exists(Path.Combine(Folder,"shortcut-choice.txt")))) {
        int result=ConfigureIcons(node,false,setup);
        if(result>=0) return result;
      }
      if(args.Length==0 && StartUpdate(node)) return 0;
      using (var sha=System.Security.Cryptography.SHA256.Create()) {
        string scope=BitConverter.ToString(sha.ComputeHash(System.Text.Encoding.UTF8.GetBytes(
          Path.GetFullPath(Profile).TrimEnd('\\').ToUpperInvariant()))).Replace("-","").Substring(0,24);
        bool owner, reopen=false, cleared=false;
        string message=null;
        using (var mutex=new Mutex(true,@"Local\OrcaBotGroups."+scope,out owner)) {
          try {
            // A desktop without a window may be in the tray, starting or about to exit, and it removes
            // its record early on exit. Launching settles it: the running instance shows its window,
            // or the new process takes over. Every launch carries the pipes, so whichever process
            // ends up as the desktop can show groups.
            for (int waits=0, asks=0;;) {
              var desktop=FindDesktop(exe);
              if (desktop==Desktop.Open) {
                if (owner)
                  message="已打开的 Orca 无法补上左栏工具。如果左栏还没显示，请先保存工作并完全退出 Orca，再用此入口打开。";
                break;
              }
              if (desktop==Desktop.Closed && !owner) {
                // Another launcher is starting Orca or waiting for it to exit.
                owner=Acquire(mutex);
                if (owner || ++waits<7) continue;
                message="Orca 正在启动或上次会话仍在退出。稍后若仍没有窗口，请再点一次图标。";
                break;
              }
              if (asks++==4) {
                if (owner && !cleared && desktop==Desktop.Closed && EndLeftover(exe)) {
                  cleared=true;
                  asks=0;
                  continue;
                }
                message="Orca 已在运行或仍在退出。如果没有看到窗口，请从系统托盘打开，或稍后再试。";
                break;
              }
              if (owner) {
                try { File.WriteAllText(Path.Combine(Folder,"last-start.log"),""); } catch(IOException) {} catch(UnauthorizedAccessException) {}
              }
              bool ours=false;
              var session=Launch(exe,node,delegate { ours=true; if(!owner) owner=Acquire(mutex); });
              if (session==Session.Restart) { reopen=true; break; }
              if (ours || session==Session.Ended) break;
              else if (desktop==Desktop.Closed) Thread.Sleep(1000);
            }
          } finally { if(owner) mutex.ReleaseMutex(); }
        }
        if (reopen) Reopen();
        if (message!=null) Notice(message,false);
        return 0;
      }
    } catch (Exception e) { return Notice("无法启动左栏工具。请从官方入口打开 Orca。"+e.GetType().Name,check); }
  }
}
