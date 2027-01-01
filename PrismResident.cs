// Local optional Windows launcher. No hook, socket, simulated input or process termination.
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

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
    // One non-activating surface, from spawn to the first mounted workspace.
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [StructLayout(LayoutKind.Sequential)] struct Bounds { public int x,y,right,bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Origin { public int x,y; }
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int size; public Bounds screen,work; public int flags; }
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Origin point);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Origin point,int fallback);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorInfo info);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window,out Bounds rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window,ref Origin point);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int w,int h,uint flags);
    static Intro opening;
    static void FinishIntro(bool success) {
        if(opening!=null){opening.end=success?1:2;opening=null;}
    }
    sealed class Intro {
        public volatile int end;
        public volatile bool bridge;
        readonly Stopwatch elapsed=Stopwatch.StartNew();
        readonly bool zh,dark;
        readonly int fps;
        readonly string quote;
        public Intro(string[] parts) {
            zh=parts[2]=="zh";fps=parts[3]=="60"?60:parts[3]=="15"?15:30;
            quote=Encoding.UTF8.GetString(Convert.FromBase64String(parts[4]));
            dark=parts[1]=="D" || (parts[1]=="A" && Object.Equals(0,Microsoft.Win32.Registry.GetValue(
                @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1)));
        }
        public void Start() {
            var thread=new Thread(Run){IsBackground=true,Name="Astra opening"};
            thread.SetApartmentState(ApartmentState.STA);thread.Start();
        }
        static bool ForegroundHost(IntPtr hwnd) {
            int id;var name=new StringBuilder(80);
            if(hwnd==IntPtr.Zero || GetClassName(hwnd,name,80)==0 || name.ToString()!="Chrome_WidgetWin_1" ||
               GetWindowThreadProcessId(hwnd,out id)==0)return false;
            try {using(var p=Process.GetProcessById(id))return p.ProcessName.Equals("ChatGPT",StringComparison.OrdinalIgnoreCase) && IsHost(p);}
            catch {return false;}
        }
        readonly IntPtr launchFront=GetForegroundWindow();
        bool CanShow(IntPtr front) {
            return end==0 && elapsed.ElapsedMilliseconds<2000 &&
                (front==launchFront || front==IntPtr.Zero || launchFront==IntPtr.Zero || ForegroundHost(front));
        }
        static bool WorkArea(out Bounds area) {
            Origin cursor;var info=new MonitorInfo{size=Marshal.SizeOf(typeof(MonitorInfo))};
            bool ok=GetCursorPos(out cursor) && GetMonitorInfo(MonitorFromPoint(cursor,2),ref info);
            area=info.work;return ok;
        }
        static bool ClientArea(IntPtr host,out Bounds area) {
            var pt=new Origin();area=new Bounds();
            if(IsIconic(host) || !IsWindowVisible(host) || !GetClientRect(host,out area) ||
                area.right<360 || area.bottom<260 || !ClientToScreen(host,ref pt))return false;
            area.x=pt.x;area.y=pt.y;area.right+=pt.x;area.bottom+=pt.y;return true;
        }
        static bool Follow(ref IntPtr host,IntPtr initial,IntPtr handle,IntPtr front,ref Bounds area) {
            bool arriving=front!=IntPtr.Zero && front!=handle && front!=host;
            if(arriving) {
                if(host==IntPtr.Zero && front==initial)return true;
                if(!ForegroundHost(front))return false; // switched to another application
                host=front;
            }
            if(host==IntPtr.Zero)return true;
            Bounds next;
            if(!ClientArea(host,out next))return false;
            if(!arriving && next.Equals(area))return true;
            area=next;
            // Raise only our own window on hand-off, even when both rectangles match.
            // HWND_TOP (not TOPMOST), SWP_NOACTIVATE; later resizes keep the Z order.
            return SetWindowPos(handle,IntPtr.Zero,area.x,area.y,area.right-area.x,area.bottom-area.y,arriving?0x10u:0x14u);
        }
        void Run() {
            // No message pump or idle renderer is retained between cold starts.
            Window win=null;
            try {
                if(!CanShow(GetForegroundWindow()) || SystemParameters.HighContrast || !SystemParameters.ClientAreaAnimation)return;
                var sky=new Sky(dark,zh,quote);
                var skip=new Button{Content=zh?"跳过":"Skip",FontSize=12,Padding=new Thickness(12,5,12,5),
                    Margin=new Thickness(20),HorizontalAlignment=HorizontalAlignment.Right,VerticalAlignment=VerticalAlignment.Bottom,
                    Foreground=sky.ink,Background=sky.paper,BorderBrush=sky.signal,Cursor=System.Windows.Input.Cursors.Hand};
                var grid=new Grid();grid.Children.Add(sky);grid.Children.Add(skip);
                win=new Window{Title="Ad Astra",ShowInTaskbar=false,WindowStyle=WindowStyle.None,ResizeMode=ResizeMode.NoResize,
                    ShowActivated=false,Background=sky.paper,Content=grid,WindowStartupLocation=WindowStartupLocation.Manual};
                skip.Click+=delegate{end=2;};
                win.PreviewKeyDown+=(s,e)=>{if(e.Key==System.Windows.Input.Key.Escape){e.Handled=true;end=2;}};
                win.Closed+=delegate{end=2;};
                sky.Frame(0,bridge);
                var handle=new WindowInteropHelper(win).EnsureHandle();
                // WPF can take longer than the app. A missed splash stays missed.
                var initial=GetForegroundWindow();
                if(initial==IntPtr.Zero)initial=launchFront;
                var host=ForegroundHost(initial)?initial:IntPtr.Zero;
                Bounds area;
                if(!(host==IntPtr.Zero ? WorkArea(out area) : ClientArea(host,out area)))return;
                var px=HwndSource.FromHwnd(handle).CompositionTarget.TransformFromDevice;
                win.Left=area.x*px.M11;win.Top=area.y*px.M22;
                win.Width=(area.right-area.x)*px.M11;win.Height=(area.bottom-area.y)*px.M22;
                if(!CanShow(initial))return;
                win.Show();
                var timer=new DispatcherTimer{Interval=TimeSpan.FromMilliseconds(1000.0/fps)};
                timer.Tick+=delegate{
                    double ms=elapsed.Elapsed.TotalMilliseconds;
                    if(end!=0 || ms>=12000 || SystemParameters.HighContrast || !SystemParameters.ClientAreaAnimation ||
                       !Follow(ref host,initial,handle,GetForegroundWindow(),ref area)) {
                        timer.Stop();timer.Dispatcher.InvokeShutdown();return;
                    }
                    sky.Frame(ms/1000,bridge);
                };
                timer.Start();Dispatcher.Run();
            } catch { /* Never hold up startup on a display or window race. */ }
            finally {if(win!=null)try{win.Close();}catch{}}
        }
    }
    // Same grid, tilted orbit, dial and three-colour registration strip as
    // Studio. Cache the static artwork; only the beacons and dial move.
    sealed class Sky : FrameworkElement {
        public readonly Brush paper,ink,signal;
        readonly Brush gold,teal;
        readonly bool zh;
        readonly string quote;
        readonly Pen ring,tick;
        readonly Point[] stars=new Point[76];
        DrawingGroup plate;
        FormattedText status;
        bool linked;
        double time;
        static Brush Paint(string value) {
            var b=new SolidColorBrush((Color)ColorConverter.ConvertFromString(value));b.Freeze();return b;
        }
        public Sky(bool dark,bool chinese,string line) {
            zh=chinese;quote=line;
            paper=Paint(dark?"#111317":"#f3f1e8");ink=Paint(dark?"#f4f2ea":"#181a1f");signal=Paint(dark?"#ff8e84":"#a83228");
            gold=Paint(dark?"#ebb04c":"#e59a38");teal=Paint(dark?"#7ec5ba":"#74b8ae");
            ring=new Pen(signal,1);tick=new Pen(ink,1);
            var random=new Random(105);
            for(int i=0;i<stars.Length;i++)stars[i]=new Point(random.NextDouble()-.5,random.NextDouble()-.5);
        }
        static FormattedText Label(string text,Brush color,double size) {
            return new FormattedText(text,System.Globalization.CultureInfo.CurrentUICulture,FlowDirection.LeftToRight,
                new Typeface("Consolas, Microsoft YaHei UI, Segoe UI"),size,color);
        }
        static void Center(DrawingContext c,FormattedText text,double y) {
            c.DrawText(text,new Point(-text.Width/2,y-text.Height/2));
        }
        public void Frame(double seconds,bool bridge) {
            time=seconds;
            if(status==null || linked!=bridge) {
                linked=bridge;
                status=Label(zh?(linked?"正在载入工作区":"正在启动 Codex"):(linked?"Loading workspace":"Starting Codex"),ink,13);
            }
            InvalidateVisual();
        }
        protected override void OnRenderSizeChanged(SizeChangedInfo info) {base.OnRenderSizeChanged(info);plate=null;}
        void BuildPlate(double w,double h,double scale) {
            plate=new DrawingGroup();
            using(var c=plate.Open()) {
                c.DrawRectangle(paper,null,new Rect(0,0,w,h));
                var grid=new Pen(ink,1);
                for(int i=0;i<Math.Max(w,h);i+=24) {
                    c.PushOpacity(i%144==0?.13:.052);
                    if(i<w)c.DrawLine(grid,new Point(i+.5,0),new Point(i+.5,h));
                    if(i<h)c.DrawLine(grid,new Point(0,i+.5),new Point(w,i+.5));
                    c.Pop();
                }
                c.DrawRectangle(signal,null,new Rect(0,h-4,w*.30,4));
                c.DrawRectangle(gold,null,new Rect(w*.30,h-4,w*.29,4));
                c.DrawRectangle(teal,null,new Rect(w*.59,h-4,w*.29,4));
                c.PushTransform(new TranslateTransform(w/2,h/2));
                var veil=new RadialGradientBrush{RadiusX=.5,RadiusY=.5};
                var bg=((SolidColorBrush)paper).Color;
                veil.GradientStops.Add(new GradientStop(bg,.44));bg.A=0;veil.GradientStops.Add(new GradientStop(bg,1));
                c.DrawRectangle(veil,null,new Rect(-w*.40,-h*.32,w*.80,h*.64));
                c.PushTransform(new ScaleTransform(scale,scale));
                Center(c,Label("RHINE LAB  //  LONE TRAIL",signal,Math.Max(13,9/scale)),-77);
                // Outlined display lettering needs no installed fonts or font downloads.
                var title=Geometry.Parse("M0,64 L16,0 H40 L56,64 H42 L38,50 H18 L14,64 Z M21,39 H35 L29,12 H27 Z "+
                    "M72,0 H110 L120,10 V54 L110,64 H72 Z M86,12 V52 H104 L106,50 V14 L104,12 Z "+
                    "M168,64 L184,0 H208 L224,64 H210 L206,50 H186 L182,64 Z M189,39 H203 L197,12 H195 Z "+
                    "M240,10 L250,0 H285 V12 H254 V25 L286,30 V54 L276,64 H240 V52 H272 V40 L240,35 Z "+
                    "M301,0 H351 V12 H333 V64 H319 V12 H301 Z M367,0 H407 L417,10 V34 L408,43 L421,64 H405 L393,44 H381 V64 H367 Z M381,12 V32 H403 V12 Z "+
                    "M436,64 L452,0 H476 L492,64 H478 L474,50 H454 L450,64 Z M457,39 H471 L465,12 H463 Z");
                c.PushTransform(new TranslateTransform(-246,-44));c.DrawGeometry(ink,null,title);c.Pop();
                Center(c,Label(zh?String.Join("\u2009",quote.ToCharArray()):quote,ink,Math.Max(16,Math.Min(20,11/scale))),62);
                c.Pop();c.Pop();
            }
            plate.Freeze();
        }
        protected override void OnRender(DrawingContext c) {
            double w=ActualWidth,h=ActualHeight,scale=Math.Min(1,Math.Min(w/890,h/520));
            if(w<1 || h<4)return;
            if(plate==null)BuildPlate(w,h,scale);
            c.DrawDrawing(plate);
            c.PushTransform(new TranslateTransform(w/2,h/2));
            for(int i=0;i<stars.Length;i++) {
                double x=stars[i].X*w,y=stars[i].Y*h;
                if(Math.Abs(x)<270*scale && Math.Abs(y)<155*scale)continue;
                c.PushOpacity(.4+.28*Math.Sin(time*2+i));
                c.DrawEllipse(i%5==0?signal:ink,null,new Point(x,y),i%4==0?1.6:1,i%4==0?1.6:1);c.Pop();
            }
            c.PushTransform(new RotateTransform(-15));
            double rx=Math.Min(w*.37,h*.83),ry=Math.Max(scale*175,Math.Min(h*.21,w*.22));
            c.PushOpacity(.46);c.DrawEllipse(null,ring,new Point(),rx,ry);c.Pop();
            for(int i=0;i<22;i++) {
                double a=time*.91-.78-i*.016;
                c.PushOpacity(1-i/22.0);
                c.DrawEllipse(signal,null,new Point(rx*Math.Cos(a),ry*Math.Sin(a)),i==0?4:1.25,i==0?4:1.25);c.Pop();
            }
            c.Pop();
            c.PushTransform(new ScaleTransform(scale,scale));
            c.PushTransform(new TranslateTransform(0,-125));
            c.DrawEllipse(paper,new Pen(ink,1.3),new Point(),19,19);
            for(int n=0;n<12;n++) {
                double angle=time*.45+n*Math.PI/6,x=Math.Cos(angle),y=Math.Sin(angle);
                c.DrawLine(tick,new Point(13*x,13*y),new Point(10*x,10*y));
            }
            c.PushTransform(new RotateTransform(-32+10*Math.Sin(time*2)));
            c.DrawEllipse(null,new Pen(signal,2),new Point(),26,5);c.Pop();c.Pop();
            if(status!=null)Center(c,status,107);
            for(int k=-1;k<=1;k++) {
                c.PushOpacity(.6+.4*Math.Cos(time*5-k));c.DrawEllipse(k<0?signal:k==0?gold:teal,null,new Point(k*12,132),3,3);c.Pop();
            }
            c.Pop();c.Pop();
        }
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
    static readonly AutoResetEvent pipeReady=new AutoResetEvent(false);
    static void Send(string line) { if(child!=null && !child.HasExited)child.StandardInput.WriteLine(line); }
    static void StartChild() {
        var psi=new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"nodejs\node.exe"),@"bin\resident.cjs --supervised") {
            WorkingDirectory=Root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true };
        // Explorer can pass case-duplicate environment names. Do not materialize the
        // .NET Framework EnvironmentVariables dictionary (throws on such duplicates).
        Environment.SetEnvironmentVariable("NODE_OPTIONS",null,EnvironmentVariableTarget.Process);
        Environment.SetEnvironmentVariable("NODE_PATH",null,EnvironmentVariableTarget.Process);
        var p=new Process{StartInfo=psi};
        p.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs args){
            if(args.Data!=null && sender==child){messages.Enqueue(args.Data);pipeReady.Set();}
        };
        child=p; ready=false; present=false; lastHeart=DateTime.MinValue; nextPing=DateTime.MinValue; childAt=DateTime.UtcNow;nextProbe=nextSample=DateTime.MinValue;
        try{p.Start();p.BeginOutputReadLine();p.BeginErrorReadLine();}catch{child=null;p.Dispose();throw;}
    }
    // No persistent window or taskbar icon. The only launch authority is an explicit shortcut
    // request, never a login, restart, elapsed timer or disappearing host.
    static void Tick() {
        DateTime now=DateTime.UtcNow;
        if(child!=null && child.HasExited) {
            FinishIntro(false);
            Record("node-exit","NODE_EXIT_"+child.ExitCode);Report("NODE_EXIT_"+child.ExitCode);child.Dispose();child=null;ready=false;
            string discarded;while(messages.TryDequeue(out discarded)){}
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
            if(msg.StartsWith("INTRO ",StringComparison.Ordinal)) {
                FinishIntro(false);
                try {opening=new Intro(msg.Split(' '));opening.Start();}catch{opening=null;}
            }
            if(msg=="BRIDGE" && opening!=null)opening.bridge=true;
            if(msg=="PAINTED" || msg=="MOUNTED")FinishIntro(true);
            if(msg=="WAIT" || msg=="BUSY" || msg=="NATIVE")FinishIntro(false);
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
        } else if(present){FinishIntro(false);Send("absent");Report("IDLE");}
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
                        var events=new WaitHandle[]{stop,open,pipeReady};
                        while(Enabled && !Maintenance) {
                            int signal=WaitHandle.WaitAny(events,child!=null && ready ? (present ? 400 : 1500) : 100);
                            if(signal==0||stop.WaitOne(0)||!Enabled||Maintenance)break;
                            if(signal==1 && DateTime.UtcNow>=nextWake)openUntil=DateTime.UtcNow.AddSeconds(10);
                            try{Tick();}catch(Exception ex){Report(ex.GetType().Name+"_"+ex.HResult);}
                        }
                        stop.Set();
                    }
                }finally{
                    FinishIntro(false);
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
