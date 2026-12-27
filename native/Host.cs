using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

// The browser owns this process. Relay native messaging frames without parsing
// credentials or accepting commands or paths from extension messages.
class Host {
    static void Pump(Stream source, Stream sink) {
        byte[] data = new byte[16384];
        int n;
        while ((n = source.Read(data, 0, data.Length)) > 0) {
            sink.Write(data, 0, n);
            sink.Flush();
        }
    }
    static int Main(string[] args) {
        try {
            string[] settings = File.ReadAllLines(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "paths.txt"));
            if (args.Length < 1 || args[0] != settings[0]) return 2;
            var start = new ProcessStartInfo(settings[1], "-I -B \"" + settings[2] + "\" --native");
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.RedirectStandardInput = true;
            start.RedirectStandardOutput = true;
            using (var child = Process.Start(start)) {
                var thread = new Thread(() => {
                    try { Pump(Console.OpenStandardInput(), child.StandardInput.BaseStream); }
                    catch (IOException) { }
                    finally { try { child.StandardInput.Close(); } catch { } }
                });
                thread.IsBackground = true;
                thread.Start();
                Pump(child.StandardOutput.BaseStream, Console.OpenStandardOutput());
                if (!child.WaitForExit(3000)) child.Kill();
                return 0;
            }
        } catch { return 1; }
    }
}
