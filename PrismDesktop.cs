using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

internal static class PrismDesktop {
    const string Name = "Codex Prism";
    static void Warn(string msg) { MessageBox.Show(msg, Name, MessageBoxButtons.OK, MessageBoxIcon.Information); }
    [STAThread]
    static void Main() {
        Application.EnableVisualStyles();
        var root = AppDomain.CurrentDomain.BaseDirectory;
        var info = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe"), @"bin\desktop.cjs") {
            WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        using (var child = new Process { StartInfo = info })
        using (var tray = new NotifyIcon())
        using (var menu = new ContextMenuStrip())
        using (var timer = new Timer { Interval = 450 }) {
            try {
                child.Start();
                child.BeginErrorReadLine();
                tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                tray.Text = "Codex Prism · 右键停止美化服务";
                menu.Items.Add("停止 Prism（不关闭 Codex）", null, delegate {
                    if (!child.HasExited) try { child.StandardInput.Close(); } catch (IOException) { }
                });
                tray.ContextMenuStrip = menu;
                timer.Tick += delegate {
                    if (child.HasExited) Application.ExitThread();
                    else if (!tray.Visible) tray.Visible = true;
                };
                timer.Start();
                Application.Run();
                tray.Visible = false;
                if (!child.HasExited || child.ExitCode == 0) return;
                string status = child.StandardOutput.ReadToEnd().Trim();
                if (child.ExitCode == 3) Warn("发现残留的 Prism 锁。请先确认原服务已退出，再按 README 的说明处理。没有关闭任何应用。");
                else if (status == "BUSY" || child.ExitCode == 2) Warn("Codex 正在使用，暂时无法连接。请先保存工作，等任务结束并从托盘退出 Codex，再双击此快捷方式。");
                else Warn("未能启动 Prism。请在应用目录中运行 Start-Prism.cmd 查看原因。不会强制退出 Codex。");
            } catch (Exception error) { Warn("启动失败：" + error.Message); }
            finally { tray.Visible = false; }
        }
    }
}
