/**
 * The Windows side of the computer tools: one long-lived Windows PowerShell process that compiles a small C# class (P/Invoke into
 * user32, no native module to build) and answers one JSON request per line on stdin with one JSON line on stdout.
 *
 * It captures the primary display and sends mouse and keyboard input with SendInput, in the display's own pixels. Every input
 * operation checks, inside the same call and right before the input is sent, that the display is the size of the last picture and
 * that the window the input lands in (the top-level window under the point, or the window with the keyboard) is not one the agent
 * never operates (the deny list the host passes with the request: programs, window classes and Tomverse's own processes); for a
 * point it also checks that the pointer is on the target and the same window is still under it. A double click checks again before
 * its second click, a scroll before each wheel input, and typing before each batch of characters. When a later input is refused
 * after an earlier one went out the answer says how much went out, so a partial action is never reported as nothing done. The host
 * ends this process when the person stops the agent. The C# is C# 5: that is what Windows PowerShell 5.1 compiles.
 *
 * The text is ASCII: non-ASCII characters travel as \uXXXX escapes in both directions, so no console code page can change them.
 */
export const WINDOWS_COMPUTER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$source = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

public static class Cu {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTUNION u; }
  [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out int value, int size);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);

  static JavaScriptSerializer js = new JavaScriptSerializer();

  public static void Init() {
    js.MaxJsonLength = int.MaxValue;
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
    catch (Exception) { try { SetProcessDPIAware(); } catch (Exception) { } }
  }

  static string ClassOf(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, s.Capacity); return s.ToString(); }
  static uint PidOf(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
  static string AppOf(uint pid) { try { return Process.GetProcessById((int)pid).ProcessName; } catch (Exception) { return ""; } }
  static int ScreenW() { return GetSystemMetrics(0); }
  static int ScreenH() { return GetSystemMetrics(1); }

  // The top-level window a window belongs to (GA_ROOT), so a control or a child is judged by the window that holds it.
  static IntPtr Root(IntPtr h) { return h == IntPtr.Zero ? IntPtr.Zero : GetAncestor(h, 2); }
  static IntPtr RootAt(int x, int y) { var p = new POINT(); p.X = x; p.Y = y; return Root(WindowFromPoint(p)); }
  static IntPtr Focus() { return Root(GetForegroundWindow()); }

  static void Describe(IntPtr h, Dictionary<string, object> d, string prefix) {
    uint pid = PidOf(h);
    d[prefix + "App"] = AppOf(pid); d[prefix + "Cls"] = ClassOf(h); d[prefix + "Pid"] = (int)pid;
  }

  // ── the windows the agent never operates ──
  static HashSet<string> DenyApps = new HashSet<string>();
  static HashSet<string> DenyClasses = new HashSet<string>();
  static HashSet<int> DenyPids = new HashSet<int>();

  static void LoadDeny(Dictionary<string, object> r) {
    DenyApps.Clear(); DenyClasses.Clear(); DenyPids.Clear();
    var deny = (Dictionary<string, object>)r["deny"];
    // Any list shape the serializer gives (object[] today, ArrayList for some versions) is read the same way.
    foreach (object name in (System.Collections.IEnumerable)deny["programs"]) DenyApps.Add((string)name);
    foreach (object cls in (System.Collections.IEnumerable)deny["classes"]) DenyClasses.Add((string)cls);
    foreach (object pid in (System.Collections.IEnumerable)deny["pids"]) DenyPids.Add(Convert.ToInt32(pid));
  }

  // Every top-level window that can be seen on the primary display (shown, not minimized, not cloaked, on the screen), read after
  // the picture: the host keeps a picture from leaving while a password manager or a sign-in prompt is anywhere on it.
  static List<object> Shown(int sw, int sh) {
    var seen = new HashSet<string>();
    var list = new List<object>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      RECT r;
      if (!GetWindowRect(h, out r)) return true;
      if (r.Right - r.Left < 2 || r.Bottom - r.Top < 2 || r.Right <= 0 || r.Bottom <= 0 || r.Left >= sw || r.Top >= sh) return true;
      var w = new Dictionary<string, object>();
      Describe(h, w, "");
      if (seen.Add(w["App"] + "|" + w["Cls"] + "|" + w["Pid"])) list.Add(w);
      return true;
    }, IntPtr.Zero);
    return list;
  }

  // The same rule as windowDenial in computer-deny.ts: Tomverse's own processes, a program on the list or with no name, a class on the list.
  static bool Denied(IntPtr h) {
    if (h == IntPtr.Zero) return true;
    uint pid = PidOf(h);
    if (DenyPids.Contains((int)pid)) return true;
    string app = AppOf(pid).Trim().ToLowerInvariant();
    if (app.EndsWith(".exe")) app = app.Substring(0, app.Length - 4);
    if (app.Length == 0 || DenyApps.Contains(app) || app.StartsWith("tomverse")) return true;
    return DenyClasses.Contains(ClassOf(h));
  }

  static Dictionary<string, object> Capture(int maxEdge, Dictionary<string, object> d) {
    int sw = ScreenW(), sh = ScreenH();
    if (sw <= 0 || sh <= 0) throw new Exception("The display has no size.");
    IntPtr fg = Focus();
    if (fg != IntPtr.Zero) Describe(fg, d, "fg");
    using (var full = new Bitmap(sw, sh, PixelFormat.Format32bppRgb)) {
      // SourceCopy alone: .NET Framework rejects a combined value of this enum, and with the desktop composited, layered windows are
      // in the picture anyway.
      using (var g = Graphics.FromImage(full)) g.CopyFromScreen(0, 0, 0, 0, new Size(sw, sh), CopyPixelOperation.SourceCopy);
      // Read after the picture too, so a window that came up while it was taken is judged with the rest.
      IntPtr after = Focus();
      if (after != IntPtr.Zero && after != fg) Describe(after, d, "fg2");
      d["shown"] = Shown(sw, sh);
      int outW = sw, outH = sh, edge = Math.Max(sw, sh);
      if (edge > maxEdge) { outW = Math.Max(1, (int)((long)sw * maxEdge / edge)); outH = Math.Max(1, (int)((long)sh * maxEdge / edge)); }
      using (var small = new Bitmap(outW, outH, PixelFormat.Format24bppRgb)) {
        using (var g = Graphics.FromImage(small)) {
          g.InterpolationMode = InterpolationMode.HighQualityBicubic;
          g.DrawImage(full, new Rectangle(0, 0, outW, outH), new Rectangle(0, 0, sw, sh), GraphicsUnit.Pixel);
        }
        d["imageW"] = outW; d["imageH"] = outH; d["physW"] = sw; d["physH"] = sh;
        string mime = "image/png";
        byte[] bytes;
        using (var ms = new MemoryStream()) { small.Save(ms, ImageFormat.Png); bytes = ms.ToArray(); }
        if (bytes.Length > 2900000) {
          mime = "image/jpeg";
          ImageCodecInfo codec = null;
          foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") codec = c;
          var p = new EncoderParameters(1);
          p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 75L);
          using (var ms = new MemoryStream()) { small.Save(ms, codec, p); bytes = ms.ToArray(); }
        }
        d["mediaType"] = mime; d["base64"] = Convert.ToBase64String(bytes);
      }
    }
    return d;
  }

  // ── input ──
  static INPUT Key(ushort vk, ushort scan, uint flags) {
    var i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i;
  }
  static INPUT Mouse(uint flags, uint data) {
    var i = new INPUT(); i.type = 0; i.u.mi.dwFlags = flags; i.u.mi.mouseData = data; return i;
  }
  // The system tick read just before the last input this process sent, and whether this request sent any. Read before, so that
  // nothing that happens after the input went out, however long this thread is held up, can be taken for the agent's own. Input is stamped on the same
  // clock (GetLastInputInfo and Environment.TickCount are both timer ticks), so the host can tell later input from the agent's own.
  static uint LastSent;
  static bool Sent;

  static void Send(params INPUT[] inputs) {
    uint before = (uint)Environment.TickCount;
    uint n = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
    if (n > 0) { LastSent = before; Sent = true; }
    if (n != (uint)inputs.Length) throw new Exception("The input was not accepted by Windows.");
  }
  static bool IsExtended(int vk) { return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E; }

  static string SizeCheck(Dictionary<string, object> r) {
    return ScreenW() != Convert.ToInt32(r["w"]) || ScreenH() != Convert.ToInt32(r["h"]) ? "resized" : null;
  }

  // The last look before a mouse input: the display is the same size, the pointer is where it was put, and the window under it is
  // the one that was checked. The pointer can be moved by the person or by another program after it was set.
  static string PointCheck(Dictionary<string, object> r, IntPtr target, int px, int py) {
    string why = SizeCheck(r);
    if (why != null) return why;
    POINT c;
    if (!GetCursorPos(out c) || Math.Abs(c.X - px) > 1 || Math.Abs(c.Y - py) > 1) return "cursor-moved";
    return RootAt(px, py) == target ? null : "changed";
  }

  // A refusal. When some of the inputs already went out, how many of how many is reported: the action was not left untouched.
  static Dictionary<string, object> Refused(Dictionary<string, object> d, string why, int done, int of) {
    d["performed"] = false; d["reason"] = why;
    if (done > 0) { d["done"] = done; d["of"] = of; }
    return d;
  }

  static Dictionary<string, object> DeniedAt(Dictionary<string, object> d, IntPtr h) {
    d["performed"] = false; d["reason"] = "denied";
    if (h != IntPtr.Zero) Describe(h, d, "win");
    return d;
  }

  static int IdleMs() { return (int)((uint)Environment.TickCount - InputTick()); }

  // The tick of the last input of any kind, as the system stamped it.
  static uint InputTick() { var i = new LASTINPUTINFO(); i.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)); GetLastInputInfo(ref i); return i.dwTime; }

  // Whether input that is not the agent's came after the agent's own last input of this request. The system stamps input
  // in timer ticks, so one tick of slack keeps the agent's own input from counting.
  static bool OtherInputSince() {
    return Sent && unchecked((int)(InputTick() - LastSent)) > 16;
  }

  static Dictionary<string, object> Act(Dictionary<string, object> r) {
    var d = new Dictionary<string, object>();
    LoadDeny(r);
    string why = SizeCheck(r);
    if (why != null) { d["performed"] = false; d["reason"] = why; return d; }
    string kind = (string)r["kind"];
    if (kind == "click" || kind == "scroll") {
      int px = Convert.ToInt32(r["x"]), py = Convert.ToInt32(r["y"]);
      if (px < 0 || py < 0 || px >= ScreenW() || py >= ScreenH()) { d["performed"] = false; d["reason"] = "outside"; return d; }
      IntPtr target = RootAt(px, py);
      if (Denied(target)) return DeniedAt(d, target);
      if (!SetCursorPos(px, py)) { d["performed"] = false; d["reason"] = "cursor-failed"; return d; }
      Thread.Sleep(20);
      if (kind == "click") {
        bool right = (string)r["button"] == "right";
        uint down = right ? 0x8u : 0x2u, up = right ? 0x10u : 0x4u;
        int times = (bool)r["double"] ? 2 : 1;
        for (int i = 0; i < times; i++) {
          try {
            why = PointCheck(r, target, px, py);
            if (why == null && i > 0 && OtherInputSince()) why = "user-input";
            if (why == null) Send(Mouse(down, 0), Mouse(up, 0));
          } catch (Exception) { if (i == 0) throw; why = "input-failed"; }
          if (why != null) return Refused(d, why, i, times);
          if (i + 1 < times) Thread.Sleep(60);
        }
      } else {
        int dx = Convert.ToInt32(r["dx"]), dy = Convert.ToInt32(r["dy"]);
        int steps = (dy != 0 ? 1 : 0) + (dx != 0 ? 1 : 0), done = 0;
        if (dy != 0) {
          why = PointCheck(r, target, px, py);
          if (why != null) return Refused(d, why, done, steps);
          Send(Mouse(0x800, unchecked((uint)(-dy * 120))));
          done++;
        }
        if (dx != 0) {
          try {
            why = PointCheck(r, target, px, py);
            if (why == null && done > 0 && OtherInputSince()) why = "user-input";
            if (why == null) Send(Mouse(0x1000, unchecked((uint)(dx * 120))));
          } catch (Exception) { if (done == 0) throw; why = "input-failed"; }
          if (why != null) return Refused(d, why, done, steps);
        }
      }
      d["performed"] = true;
    } else if (kind == "key") {
      IntPtr focus = Focus();
      if (focus == IntPtr.Zero) { d["performed"] = false; d["reason"] = "no-focus"; return d; }
      if (Denied(focus)) return DeniedAt(d, focus);
      bool ctrl = (bool)r["ctrl"], shift = (bool)r["shift"];
      int vk = Convert.ToInt32(r["vk"]);
      var list = new List<INPUT>();
      if (ctrl) list.Add(Key(0x11, 0, 0));
      if (shift) list.Add(Key(0x10, 0, 0));
      uint ext = IsExtended(vk) ? 1u : 0u;
      list.Add(Key((ushort)vk, 0, ext)); list.Add(Key((ushort)vk, 0, ext | 2u));
      if (shift) list.Add(Key(0x10, 0, 2));
      if (ctrl) list.Add(Key(0x11, 0, 2));
      if (Focus() != focus) { d["performed"] = false; d["reason"] = "focus-lost"; return d; }
      Send(list.ToArray());
      d["performed"] = true;
    } else if (kind == "type") {
      IntPtr focus = Focus();
      if (focus == IntPtr.Zero) { d["performed"] = false; d["reason"] = "no-focus"; return d; }
      if (Denied(focus)) return DeniedAt(d, focus);
      string text = (string)r["text"];
      int sent = 0, inBatch = 0;
      var batch = new List<INPUT>();
      for (int i = 0; i < text.Length; i++) {
        char c = text[i];
        if (c != '\r') {
          if (c == '\n') { batch.Add(Key(0x0D, 0, 0)); batch.Add(Key(0x0D, 0, 2)); }
          else if (c == '\t') { batch.Add(Key(0x09, 0, 0)); batch.Add(Key(0x09, 0, 2)); }
          else { batch.Add(Key(0, c, 4)); batch.Add(Key(0, c, 6)); }
          inBatch++;
        }
        if (inBatch > 0 && (inBatch >= 16 || i == text.Length - 1)) {
          if (Focus() != focus) { d["performed"] = false; d["reason"] = "focus-lost"; d["typed"] = sent; return d; }
          // The person typed or clicked while the text was going in: the rest stays unsent, wherever their cursor is now.
          if (sent > 0 && OtherInputSince()) { d["performed"] = false; d["reason"] = "user-input"; d["typed"] = sent; return d; }
          try { Send(batch.ToArray()); }
          catch (Exception) { if (sent == 0) throw; d["performed"] = false; d["reason"] = "input-failed"; d["typed"] = sent; return d; }
          batch.Clear(); sent += inBatch; inBatch = 0; Thread.Sleep(5);
        }
      }
      d["performed"] = true; d["typed"] = sent;
    } else throw new Exception("Unknown input kind.");
    return d;
  }

  static string Escape(string json) {
    var sb = new StringBuilder(json.Length + 16);
    foreach (char c in json) { if (c > 126) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c); }
    return sb.ToString();
  }

  public static string Handle(string line) {
    var res = new Dictionary<string, object>();
    object id = null;
    try {
      var req = (Dictionary<string, object>)js.DeserializeObject(line);
      id = req["id"];
      string op = (string)req["op"];
      if (op == "ping") res["ok"] = true;
      else if (op == "idle") { res["ok"] = true; res["idleMs"] = IdleMs(); res["inputTick"] = (long)InputTick(); }
      else if (op == "capture") { res["ok"] = true; Capture(Convert.ToInt32(req["maxEdge"]), res); }
      else if (op == "act") {
        res["ok"] = true;
        Sent = false;
        foreach (var kv in Act(req)) res[kv.Key] = kv.Value;
        if (Sent) res["sentTick"] = (long)LastSent;
      }
      else throw new Exception("Unknown operation.");
    } catch (Exception e) { res.Clear(); res["ok"] = false; res["error"] = e.GetType().Name + ": " + e.Message; }
    res["id"] = id;
    return Escape(js.Serialize(res));
  }
}
'@
Add-Type -TypeDefinition $source -ReferencedAssemblies 'System.Drawing','System.Web.Extensions'
[Cu]::Init()
$stdin = [Console]::OpenStandardInput()
$reader = New-Object System.IO.StreamReader($stdin, (New-Object System.Text.UTF8Encoding($false)))
$stdout = [Console]::OpenStandardOutput()
$writer = New-Object System.IO.StreamWriter($stdout, (New-Object System.Text.UTF8Encoding($false)))
$writer.AutoFlush = $true
$writer.WriteLine('{"ready":true}')
while ($null -ne ($line = $reader.ReadLine())) {
  if ($line.Length -eq 0) { continue }
  $writer.WriteLine([Cu]::Handle($line))
}
`;
