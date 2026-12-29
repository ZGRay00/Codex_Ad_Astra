// Local optional Windows launcher. No hook, socket, simulated input or process termination.
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

internal static class Resident {
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    // A single owner per Windows session, but private control events for each install.
    const string Owner = @"Local\CodexPrismAstraR10-owner";
    static readonly string Prefix = ControlPrefix();
    static string ControlPrefix() {
        using(var sha=System.Security.Cryptography.SHA256.Create())
            return @"Local\CodexPrismAstraR102-" + BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(Root.ToUpperInvariant()))) + "-";
    }
    const string Family = "OpenAI.Codex_2p2nqsd0c76g0";
    static readonly int Session = Process.GetCurrentProcess().SessionId;
    static bool Flag(string name) { return File.Exists(Path.Combine(Root, name)); }
    static bool Enabled { get { return Flag(".prism-auto.enabled"); } }
    static bool Maintenance { get { return Flag(".prism-maint.lock") || Flag(".prism-maint.pending"); } }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr process, ref int size, StringBuilder family);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFile(string name,uint access,uint share,IntPtr attributes,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetFileInformationByHandle(SafeFileHandle file,int type,ref int info,uint size);
    // Verify and retire only the same exclusively held dead PID record. Never delete by name.
    static bool CanStart(bool strict=false) {
        if (Maintenance) return false;
        string file=Path.Combine(Root,".daemon.pid");
        if (!File.Exists(file)) return true;
        if ((File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0) return false;
        using(var handle=CreateFile(file,0x80010000,0,IntPtr.Zero,3,0x00200000,IntPtr.Zero)) {
            if(handle.IsInvalid)return false;
            using(var stream=new FileStream(handle,FileAccess.Read)) {
                if(stream.Length>16)return false;
                byte[] data=new byte[stream.Length]; if(stream.Read(data,0,data.Length)!=data.Length)return false;
                int pid; string s=Encoding.ASCII.GetString(data).TrimEnd('\r','\n');
                if(s.Length!=0) {
                    if(!int.TryParse(s,out pid)||pid<=0||s!=pid.ToString())return false;
                    try { using(var old=Process.GetProcessById(pid)) {
                        if (!old.HasExited) {
                            if(strict)return false;
                            // A PID recycled after reboot is not the owner. Use the held file's timestamp.
                            long written; if(!GetFileTime(handle,IntPtr.Zero,IntPtr.Zero,out written) || old.StartTime.ToUniversalTime() <= DateTime.FromFileTimeUtc(written).AddSeconds(3))return false;
                        }
                    } } catch(ArgumentException) {} // no such PID
                } else {
                    if(strict)return false;
                    long written; if(!GetFileTime(handle,IntPtr.Zero,IntPtr.Zero,out written)||DateTime.UtcNow<DateTime.FromFileTimeUtc(written).AddSeconds(10))return false;
                }
                int delete=1; return SetFileInformationByHandle(handle,4,ref delete,4);
            }
        }
    }
    [DllImport("kernel32.dll")] static extern bool GetFileTime(SafeFileHandle h,IntPtr create,IntPtr read,out long write);
    static bool IsHost(Process p) {
        if(p.SessionId!=Session)return false;
        int cap=256;var family=new StringBuilder(cap);
        return GetPackageFamilyName(p.Handle,ref cap,family)==0 && family.ToString()==Family &&
            p.MainModule.FileName.EndsWith(@"\app\ChatGPT.exe",StringComparison.OrdinalIgnoreCase);
    }
    // A packaged app and a normal .lnk otherwise occupy separate taskbar buttons.
    // Use documented, transient window properties only. Never change a nonempty ID.
    static string group;
    delegate bool EachWindow(IntPtr hwnd,IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow fn,IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder name,int n);
    static void GroupWindows(bool restore) {
        if(group==null)return;
        var ids=new System.Collections.Generic.HashSet<int>();
        foreach(var p in Process.GetProcessesByName("ChatGPT"))using(p){try{ids.Add(p.Id);}catch{}}
        if(ids.Count==0)return;
        EnumWindows(delegate(IntPtr h,IntPtr ignored) {
            try {
                var name=new StringBuilder(80);int id;
                if(GetWindowThreadProcessId(h,out id)==0 || !ids.Contains(id) || GetClassName(h,name,80)==0 || name.ToString()!="Chrome_WidgetWin_1")return true;
                using(var p=Process.GetProcessById(id)) {
                    if(!p.ProcessName.Equals("ChatGPT",StringComparison.OrdinalIgnoreCase)||!IsHost(p)||p.HasExited)return true;
                    int check;if(GetWindowThreadProcessId(h,out check)!=0 && check==id)SetGroup(h,restore);
                }
            }catch{} // grouping is optional; do not interrupt a launch or a task
            return true;
        },IntPtr.Zero);
    }
    [StructLayout(LayoutKind.Sequential, Pack=4)] struct Key { public Guid fmt; public uint id; }
    [StructLayout(LayoutKind.Explicit, Size=24)] struct Value { [FieldOffset(0)] public ushort type; [FieldOffset(8)] public IntPtr p; }
    [ComImport,Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface Store {
        void GetCount(out uint n); void GetAt(uint n,out Key k); void GetValue(ref Key key,out Value value); void SetValue(ref Key key,ref Value value); void Commit();
    }
    [DllImport("shell32.dll",PreserveSig=false)] static extern void SHGetPropertyStoreForWindow(IntPtr hwnd,ref Guid iid,[MarshalAs(UnmanagedType.Interface)]out Store store);
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref Value v);
    static void SetGroup(IntPtr hwnd,bool restore) {
        Guid iid=typeof(Store).GUID;Store store;SHGetPropertyStoreForWindow(hwnd,ref iid,out store);
        try {
            var key=new Key{fmt=new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),id=5};Value old;store.GetValue(ref key,out old);
            try {if(restore ? old.type!=31 || Marshal.PtrToStringUni(old.p)!=group : old.type!=0)return;}
            finally {PropVariantClear(ref old);}
            var v=new Value();if(!restore){v.type=31;v.p=Marshal.StringToCoTaskMemUni(group);}
            try {store.SetValue(ref key,ref v);store.Commit();}finally{PropVariantClear(ref v);}
        }finally{Marshal.ReleaseComObject(store);}
    }
    static bool Present() {
        foreach(var p in Process.GetProcessesByName("ChatGPT"))using(p) {
            try { if(IsHost(p))return true; }catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){return true;}
        }
        return false;
    }
    static void Activate() {
        // Shell activation uses the registered family, not a version-specific WindowsApps path.
        Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe"),"shell:AppsFolder\\"+Family+"!App"){UseShellExecute=false});
    }
    static string lastStatus;
    static void Report(string code) {
        if(code==lastStatus)return;
        lastStatus=code;
        Record("status",code);
    }
    static Process child;
    static int failures;
    static bool ready, present;
    static DateTime lastHeart, nextPing, nextStart, nextSample, nextProbe, childAt, nextWake, openUntil;
    static readonly ConcurrentQueue<string> messages=new ConcurrentQueue<string>();
    static void Send(string line) { if(child!=null && !child.HasExited)child.StandardInput.WriteLine(line); }
    static void StartChild() {
        var psi=new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"nodejs\node.exe"),@"bin\resident.cjs --supervised") {
            WorkingDirectory=Root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true };
        // Explorer can pass case-duplicate environment names. Do not materialize the
        // .NET Framework EnvironmentVariables dictionary (throws on such duplicates).
        Environment.SetEnvironmentVariable("NODE_OPTIONS",null,EnvironmentVariableTarget.Process);
        Environment.SetEnvironmentVariable("NODE_PATH",null,EnvironmentVariableTarget.Process);
        var p=new Process{StartInfo=psi};
        p.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs args){if(args.Data!=null&&sender==child)messages.Enqueue(args.Data);};
        child=p; ready=false; present=false; lastHeart=DateTime.MinValue; nextPing=DateTime.MinValue; childAt=DateTime.UtcNow;nextProbe=nextSample=DateTime.MinValue;
        try{p.Start();p.BeginOutputReadLine();p.BeginErrorReadLine();}catch{child=null;p.Dispose();throw;}
    }
    // No Windows or taskbar icon. The only launch authority is an explicit shortcut
    // request, never a login, restart, elapsed timer or disappearing host.
    static void Tick() {
        DateTime now=DateTime.UtcNow;
        if(child!=null && child.HasExited) {
            Record("node-exit","NODE_EXIT_"+child.ExitCode);Report("NODE_EXIT_"+child.ExitCode);child.Dispose();child=null;ready=false;
            if((now-childAt).TotalSeconds>45)failures=0;
            nextStart=now.AddSeconds(Math.Min(60,1<<Math.Min(6,failures++)));
        }
        if(child==null) {
            if(now<nextStart)return;
            nextStart=now.AddSeconds(3);
            if(!CanStart()){Report("LOCKED");return;}
            StartChild();return;
        }
        string msg;
        while(messages.TryDequeue(out msg)) {
            if(msg=="READY")ready=true;
            if(msg=="PONG"||msg=="READY") {
                lastHeart=now;
                if(lastStatus=="UNRESPONSIVE")Report("READY");
                if(lastStatus!=null){string state=lastStatus;lastStatus=null;Report(state);}
            }
            if(msg.StartsWith("GROUP Microsoft.AutoGenerated.")) {
                Guid parsed;
                if(Guid.TryParseExact(msg.Substring("GROUP Microsoft.AutoGenerated.".Length),"B",out parsed))group=msg.Substring(6);
            }
            if(msg=="READY"||msg=="BRIDGE"||msg=="WAIT"||msg=="NATIVE"||msg=="BUSY"||msg=="STARTING"||msg=="MOUNTED"||msg=="IDLE")Report(msg);
        }
        if((now-(lastHeart==DateTime.MinValue?childAt:lastHeart)).TotalSeconds>55)Report("UNRESPONSIVE");
        if(!ready||Maintenance)return;
        if(now>=nextPing){Send("ping");nextPing=now.AddSeconds(25);}
        bool click=openUntil>now && now>=nextWake;
        if(!click && now<nextSample)return;
        bool seen=Present();
        nextSample=now.AddSeconds(seen?2:6);
        if(seen) {
            if(!present){Send("present");nextProbe=now.AddSeconds(6);}
            if(!click)GroupWindows(false);
            if(now>=nextProbe){Send("probe");nextProbe=now.AddSeconds(15);}
        } else if(present){Send("absent");Report("IDLE");}
        present=seen;
        if(!click)return;
        openUntil=DateTime.MinValue;nextWake=now.AddMilliseconds(1250);
        if(seen)Activate();else {Send("open");nextSample=now.AddMilliseconds(300);}
    }
    // A guard holds the session slot, not the click. The worker keeps the original
    // owner mutex for interoperability. Neither a PID nor a timer is launch intent.
    static bool Take(Mutex m) {
        try{return m.WaitOne(0);}catch(AbandonedMutexException){return true;}
    }
    static int Control(string name,bool signal) {
        try{using(var e=EventWaitHandle.OpenExisting(Prefix+name)){if(signal)e.Set();return 0;}}
        catch(WaitHandleCannotBeOpenedException){return 3;}
    }
    static void Record(string name,string code) {
        // One bounded snapshot per channel, never open an existing target for write.
        string target=Path.Combine(Root,".prism-auto."+name);
        string temp=target+"."+Guid.NewGuid().ToString("N")+".tmp";
        bool created=false;
        try {
            byte[] b=Encoding.ASCII.GetBytes(DateTime.UtcNow.ToString("s",System.Globalization.CultureInfo.InvariantCulture)+"Z "+code);
            using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){created=true;f.Write(b,0,b.Length);}
            if(File.Exists(target)) {
                if((File.GetAttributes(target)&FileAttributes.ReparsePoint)!=0)return;
                File.Replace(temp,target,null);
            }else File.Move(temp,target);
            created=false;
        }catch{}finally{if(created)try{File.Delete(temp);}catch{}}
    }
    static int Worker() {
        // The private stop and open events must already exist. Never create them
        // from a delayed worker process after a pause or an aborted installation.
        using(var stop=EventWaitHandle.OpenExisting(Prefix+"stop"))
        using(var open=EventWaitHandle.OpenExisting(Prefix+"open"))
        using(var slot=new Mutex(false,Prefix+"worker-slot"))
        using(var mutex=new Mutex(false,Owner)) {
            if(stop.WaitOne(0)||!Enabled||Maintenance||Control("guard",false)!=0)return 11;
            if(!Take(slot))return 12;
            try {
                if(!Take(mutex))return 12;
                try {
                    using(var alive=new EventWaitHandle(true,EventResetMode.ManualReset,Prefix+"worker")) {
                        var events=new WaitHandle[]{stop,open};
                        while(Enabled && !Maintenance) {
                            int signal=WaitHandle.WaitAny(events,child!=null && ready ? (present ? 400 : 1500) : 100);
                            if(signal==0||stop.WaitOne(0)||!Enabled||Maintenance)break;
                            if(signal==1 && DateTime.UtcNow>=nextWake)openUntil=DateTime.UtcNow.AddSeconds(10);
                            try{Tick();}catch(Exception ex){Report(ex.GetType().Name+"_"+ex.HResult);}
                        }
                        stop.Set();
                    }
                }finally{
                    try{GroupWindows(true);}catch{}
                    try{Send("stop");if(child!=null)child.WaitForExit(4000);}catch{}
                    if(child!=null)child.Dispose();mutex.ReleaseMutex();
                }
            }finally{slot.ReleaseMutex();}
        }
        return 0;
    }
    static bool Blocked(EventWaitHandle stop) {
        return stop.WaitOne(0)||!Enabled||Maintenance||Flag(".prism-auto.lock");
    }
    static int Guard(EventWaitHandle stop,EventWaitHandle open) {
        int attempts=0;
        var clock=Stopwatch.StartNew();
        var history=new System.Collections.Generic.Queue<long>();
        while(!stop.WaitOne(0)&&Enabled&&!Maintenance) {
            int code=-1;
            if(attempts>0 && Blocked(stop))return 0;
            // If only the guard had gone away, a new explicit entry can adopt
            // the still-running worker. No second Node and no guessed PID.
            using(var slot=new Mutex(false,Prefix+"worker-slot")) {
                if(!Take(slot)) {
                    try{if(WaitHandle.WaitAny(new WaitHandle[]{stop,slot})==0)return 0;}
                    catch(AbandonedMutexException){}
                    slot.ReleaseMutex();code=-2;
                } else {
                    slot.ReleaseMutex();
                    var psi=new ProcessStartInfo(Path.Combine(Root,"PrismResident.exe"),"--worker") {
                        UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Root };
                    if(stop.WaitOne(0)||!Enabled||Maintenance)return 0;
                    try{using(var p=Process.Start(psi)){p.WaitForExit();code=p.ExitCode;}}
                    catch(System.ComponentModel.Win32Exception ex){code=-Math.Abs(ex.NativeErrorCode);}
                }
            }
            if(stop.WaitOne(0))return 0;
            open.Reset(); // never replay an unconsumed click after a crash
            if(code==11||code==12||Blocked(stop)){Record("recovery","BLOCKED_"+code);return 3;}
            long now=clock.ElapsedMilliseconds;
            while(history.Count>0 && now-history.Peek()>=300000)history.Dequeue();
            if(history.Count>=3){Record("recovery","LIMIT_"+code);return 4;}
            int delay=1000<<(2*history.Count);
            history.Enqueue(now);attempts++;
            Record("recovery","RETRY_"+history.Count+"_"+code);
            if(stop.WaitOne(delay))return 0;
            if(Blocked(stop)){Record("recovery","BLOCKED_"+code);return 3;}
        }
        return 0;
    }
    static int Main(string[] args) {
        if(args.Length!=1)return 2;
        string mode=args[0];
        if(mode=="--stop"||mode=="--status")return Control("stop",mode=="--stop");
        if(mode=="--guard-status")return Control("guard",false);
        if(mode=="--worker-status")return Control("worker",false);
        if(mode=="--retire-stale") {
            try {
                if(!Enabled||Maintenance||!Flag(".prism-auto.lock")||Control("stop",false)!=3)return 3;
                return CanStart(true)?0:3;
            }catch{return 3;}
        }
        if(mode=="--worker") {
            try{return Worker();}catch(WaitHandleCannotBeOpenedException){return 11;}catch{return 13;}
        }
        if(!Enabled && mode=="--open" && !Maintenance){try{Activate();return 0;}catch{return 2;}}
        if(!Enabled||Maintenance||(mode!="--open"&&mode!="--watch"&&mode!="--start"))return 2;
        if(Flag(".prism-auto.lock") && mode!="--start")return 3;
        using(var open=new EventWaitHandle(false,EventResetMode.AutoReset,Prefix+"open"))
        using(var mutex=new Mutex(false,Owner+"-reserve")) {
            bool owner=Take(mutex);
            try {
                if(mode=="--open")open.Set();
                if(!owner)return 0;
                using(var stop=new EventWaitHandle(false,EventResetMode.ManualReset,Prefix+"stop"))
                using(var guard=new EventWaitHandle(true,EventResetMode.ManualReset,Prefix+"guard"))
                    return Guard(stop,open);
            }finally{if(owner)mutex.ReleaseMutex();}
        }
    }
}
