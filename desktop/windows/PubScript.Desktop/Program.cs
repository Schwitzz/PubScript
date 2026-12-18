using System.Diagnostics;
using System.Net.Sockets;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PubScript.Desktop;

internal static class Program
{
    private const int DefaultPort = 18081;

    [STAThread]
    private static void Main(string[] args)
    {
        if (args.Any(a => a is "--version" or "-v"))
        {
            var ver = typeof(Program).Assembly.GetName().Version?.ToString(3) ?? "0.3.5";
            Console.WriteLine($"PubScript Desktop {ver}");
            return;
        }

        ApplicationConfiguration.Initialize();

        var port = DefaultPort;
        try
        {
            var cfgPath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                ".config",
                "pubscript",
                "server.json"
            );
            if (File.Exists(cfgPath))
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(cfgPath));
                if (doc.RootElement.TryGetProperty("port", out var portProp) &&
                    portProp.TryGetInt32(out var cfgPort) &&
                    cfgPort >= 1024 && cfgPort <= 65535)
                {
                    port = cfgPort;
                }
            }
        }
        catch
        {
            // ignore malformed server.json
        }
        var envPort = Environment.GetEnvironmentVariable("PUBSCRIPT_DESKTOP_PORT");
        if (int.TryParse(envPort, out var parsed) && parsed >= 1024 && parsed <= 65535)
        {
            port = parsed;
        }

        var appRoot = Environment.GetEnvironmentVariable("PUBSCRIPT_APP_ROOT");
        if (string.IsNullOrWhiteSpace(appRoot))
        {
            appRoot = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        }

        var dataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "PubScript"
        );
        Directory.CreateDirectory(dataDir);

        Process? serverProcess = null;
        if (!IsPortListening(port))
        {
            serverProcess = StartEmbeddedServer(appRoot, dataDir, port);
            WaitForServer(port, TimeSpan.FromSeconds(15));
        }

        try
        {
            Application.Run(new MainForm($"http://127.0.0.1:{port}/", dataDir));
        }
        finally
        {
            StopServer(serverProcess);
        }
    }

    private static bool IsPortListening(int port)
    {
        try
        {
            using var client = new TcpClient();
            var task = client.ConnectAsync("127.0.0.1", port);
            return task.Wait(200) && client.Connected;
        }
        catch
        {
            return false;
        }
    }

    private static void WaitForServer(int port, TimeSpan timeout)
    {
        var sw = Stopwatch.StartNew();
        while (sw.Elapsed < timeout)
        {
            if (IsPortListening(port)) return;
            Thread.Sleep(250);
        }
    }

    private static Process? StartEmbeddedServer(string appRoot, string dataDir, int port)
    {
        var serverEntry = Path.Combine(appRoot, "server", "dist", "server.mjs");
        var webDist = Path.Combine(appRoot, "apps", "web", "dist");
        var bundledNode = Path.Combine(appRoot, "runtime", "node.exe");
        var nodeExe = File.Exists(bundledNode) ? bundledNode : "node";
        var dbPath = Path.Combine(dataDir, "pubscript.db");
        var logPath = Path.Combine(dataDir, "server.log");

        if (!File.Exists(serverEntry))
        {
            MessageBox.Show(
                $"Could not find PubScript server bundle at:\n{serverEntry}",
                "PubScript Startup Error",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return null;
        }

        var psi = new ProcessStartInfo
        {
            FileName = nodeExe,
            Arguments = $"\"{serverEntry}\"",
            WorkingDirectory = appRoot,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };

        psi.Environment["PORT"] = port.ToString();
        psi.Environment["PUBSCRIPT_DB"] = dbPath;
        psi.Environment["PUBSCRIPT_WEB_DIST"] = webDist;
        psi.Environment["PUBSCRIPT_ORIGIN"] = $"http://127.0.0.1:{port}";
        psi.Environment["PUBSCRIPT_DESKTOP"] = "1";

        try
        {
            var proc = Process.Start(psi);
            if (proc != null)
            {
                var logLock = new object();
                File.WriteAllText(logPath, $"[PubScript] Starting server on port {port} at {DateTime.UtcNow:O}{Environment.NewLine}");
                proc.OutputDataReceived += (_, e) =>
                {
                    if (e.Data == null) return;
                    lock (logLock) File.AppendAllText(logPath, e.Data + Environment.NewLine);
                };
                proc.ErrorDataReceived += (_, e) =>
                {
                    if (e.Data == null) return;
                    lock (logLock) File.AppendAllText(logPath, "[ERR] " + e.Data + Environment.NewLine);
                };
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
            }
            return proc;
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"Failed to start embedded PubScript server:\n{ex.Message}",
                "PubScript Startup Error",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return null;
        }
    }

    private static void StopServer(Process? proc)
    {
        if (proc == null) return;
        try
        {
            if (!proc.HasExited)
            {
                proc.Kill(entireProcessTree: true);
                proc.WaitForExit(3000);
            }
        }
        catch
        {
            // ignore shutdown errors
        }
        finally
        {
            proc.Dispose();
        }
    }
}

internal sealed class MainForm : Form
{
    private readonly string _url;
    private readonly string _userDataDir;
    private readonly WebView2 _webView;

    public MainForm(string url, string dataDir)
    {
        _url = url;
        _userDataDir = Path.Combine(dataDir, "WebView2");

        Text = "PubScript — Writing Studio";
        Width = 1400;
        Height = 900;
        MinimumSize = new Size(960, 640);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(20, 22, 27);

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Color.FromArgb(20, 22, 27),
        };
        Controls.Add(_webView);

        Load += async (_, _) => await InitializeWebViewAsync();
    }

    private async Task InitializeWebViewAsync()
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, _userDataDir);
            await _webView.EnsureCoreWebView2Async(env);

            _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
            _webView.CoreWebView2.NewWindowRequested += (_, e) =>
            {
                if (!string.IsNullOrWhiteSpace(e.Uri) &&
                    (e.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                     e.Uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase)))
                {
                    e.Handled = true;
                    Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true });
                }
            };

            _webView.Source = new Uri(_url);
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"WebView2 failed to initialize. Please ensure Microsoft Edge WebView2 Runtime is installed.\n\n{ex.Message}",
                "PubScript WebView2 Error",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
        }
    }
}
