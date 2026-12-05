// The Chrome native messaging host of a packaged Tomverse Desktop on Windows: the same small relay as host.ts, as a program of its own.
// A packaged Desktop cannot run host.ts: Electron's RunAsNode fuse is off, and the Electron executable itself writes a line break to
// stdout at start, which would break Chrome's length-prefixed frames. scripts/build-chrome-host.mjs compiles this file with the C#
// compiler of the .NET Framework that ships with Windows; tests/chromeHostExe.test.ts runs the compiled program through the same
// handshake cases as host.ts.
//
// Chrome starts it as `tomverse-chrome-host.exe --session <file> chrome-extension://<id>/ [--parent-window=<n>]`. It reads the session
// Desktop wrote (pipe name and secret), proves the secret to the running Desktop and checks Desktop's proof (HMAC-SHA256 over fresh
// nonces), then relays frames between Chrome (stdio) and Desktop (the pipe). It holds no state and decides nothing about pages.
// C# 5 only: the compiler that ships with the .NET Framework knows no later language version.

using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

static class TomverseChromeHost {
  const int MaxToChrome = 1024 * 1024;
  const int MaxFromChrome = 64 * 1024 * 1024;
  const int MaxFromDesktop = 1024 * 1024;
  const int MaxQueued = 1024 * 1024;
  const string PipePrefix = @"\\.\pipe\";

  static readonly object outLock = new object();
  static readonly object pipeLock = new object();
  static readonly object stateLock = new object();
  static Stream stdout;
  static NamedPipeClientStream pipe;
  static bool ready;
  // Set once Desktop's proof checks out: a ready that comes before it is refused.
  static bool proven;
  static bool ended;
  static readonly List<byte[]> queued = new List<byte[]>();
  static long queuedBytes;

  static int Main(string[] args) {
    stdout = Console.OpenStandardOutput();
    string sessionFile = null;
    string origin = null;
    for (int i = 0; i < args.Length; i++) {
      if (args[i] == "--session" && i + 1 < args.Length) sessionFile = args[i + 1];
      else if (origin == null && args[i].StartsWith("chrome-extension://", StringComparison.Ordinal)) origin = args[i];
    }

    Dictionary<string, object> session = ReadSession(sessionFile);
    if (session == null) return Finish(1, "desktop-unavailable");
    string extensionId = (string)session["extensionId"];
    if (origin != "chrome-extension://" + extensionId + "/") return Finish(1, "wrong-extension");
    byte[] secret = FromHex((string)session["secret"]);
    string pipePath = (string)session["pipe"];
    if (!pipePath.StartsWith(PipePrefix, StringComparison.Ordinal)) return Finish(1, "desktop-unavailable");

    try {
      // Overlapped: one thread reads Desktop while another writes Chrome's messages. On a handle opened for synchronous I/O, Windows
      // makes the write wait for the pending read to finish, which can be never.
      pipe = new NamedPipeClientStream(".", pipePath.Substring(PipePrefix.Length), PipeDirection.InOut, PipeOptions.Asynchronous);
      pipe.Connect(2000);
    } catch (Exception) {
      return Finish(1, "desktop-unavailable");
    }

    string nonce = NewNonce();
    // Desktop must finish the handshake within five seconds, as with host.ts.
    // Decided under the lock that turns ready on: either the handshake finished first or the host ends, never both.
    Timer handshake = new Timer(delegate {
      lock (stateLock) {
        if (ready) return;
        Finish(1, "desktop-unavailable");
      }
    }, null, 5000, Timeout.Infinite);

    Thread fromChrome = new Thread(ReadChrome);
    fromChrome.IsBackground = true;
    fromChrome.Start();

    ToDesktop(Encode("{\"t\":\"hello\",\"v\":1,\"origin\":" + Quote(origin) + ",\"nonce\":" + Quote(nonce) + "}"));
    JavaScriptSerializer json = new JavaScriptSerializer();
    json.MaxJsonLength = MaxFromDesktop;
    while (true) {
      byte[] payload;
      string error = ReadFrame(pipe, MaxFromDesktop, out payload);
      bool isReady;
      lock (stateLock) { isReady = ready; }
      if (error != null) return Finish(error == "end" ? 0 : 1, isReady ? "desktop-closed" : "desktop-unavailable");
      if (isReady) { ToChrome(payload); continue; }

      Dictionary<string, object> frame = null;
      try { frame = json.DeserializeObject(Encoding.UTF8.GetString(payload)) as Dictionary<string, object>; } catch (Exception) { }
      string type = Text(frame, "t");
      if (type == "challenge") {
        string desktopNonce = Text(frame, "nonce");
        // Desktop proves it holds the secret before anything from Chrome reaches it.
        if (desktopNonce == null || !Regex.IsMatch(desktopNonce, "^[0-9a-f]{64}$") ||
            !SameProof(ProofOf(secret, "desktop", nonce), Text(frame, "proof"))) {
          return Finish(1, "desktop-unavailable");
        }
        proven = true;
        ToDesktop(Encode("{\"t\":\"auth\",\"proof\":" + Quote(ProofOf(secret, "host", desktopNonce)) + "}"));
        continue;
      }
      if (type == "ready" && proven) {
        handshake.Dispose();
        // The queue goes out under the lock that turns ready on, so a message Chrome sends meanwhile follows it in order.
        lock (stateLock) {
          if (ended) continue;
          ready = true;
          ToChrome(Encoding.UTF8.GetBytes("{\"t\":\"host\",\"status\":\"connected\"}"));
          foreach (byte[] item in queued) ToDesktop(Frame(item));
          queued.Clear();
        }
        continue;
      }
      return Finish(1, "desktop-unavailable");
    }
  }

  // Chrome closes stdin when the extension disconnects: the host ends and the pipe with it.
  static void ReadChrome() {
    Stream stdin = Console.OpenStandardInput();
    while (true) {
      byte[] payload;
      string error = ReadFrame(stdin, MaxFromChrome, out payload);
      if (error != null) { Finish(error == "end" ? 0 : 1, null); return; }
      bool send;
      lock (stateLock) {
        send = ready;
        // Before ready only a few small messages wait (an early question); anything past that is dropped, not held.
        if (!send && queued.Count < 32 && queuedBytes + payload.Length <= MaxQueued) {
          queued.Add(payload);
          queuedBytes += payload.Length;
        }
      }
      if (send) ToDesktop(Frame(payload));
    }
  }

  static Dictionary<string, object> ReadSession(string file) {
    if (file == null) return null;
    try {
      Dictionary<string, object> value = new JavaScriptSerializer().DeserializeObject(File.ReadAllText(file, Encoding.UTF8)) as Dictionary<string, object>;
      if (value == null) return null;
      object version;
      if (!value.TryGetValue("version", out version) || !(version is int) || (int)version != 1) return null;
      string pipePath = Text(value, "pipe");
      string secret = Text(value, "secret");
      string extensionId = Text(value, "extensionId");
      if (pipePath == null || secret == null || !Regex.IsMatch(secret, "^[0-9a-f]{64}$") ||
          extensionId == null || !Regex.IsMatch(extensionId, "^[a-p]{32}$")) return null;
      return value;
    } catch (Exception) {
      return null;
    }
  }

  static string Text(Dictionary<string, object> value, string key) {
    object item;
    if (value == null || !value.TryGetValue(key, out item)) return null;
    return item as string;
  }

  /// Reads one length-prefixed frame. Returns null on success, "end" at a clean end of stream, or the reason it failed.
  static string ReadFrame(Stream stream, int max, out byte[] payload) {
    payload = null;
    byte[] header = new byte[4];
    int got = ReadFull(stream, header, 4);
    if (got == 0) return "end";
    if (got < 4) return "short";
    long length = (uint)(header[0] | header[1] << 8 | header[2] << 16 | header[3] << 24);
    if (length > max) return "frame too large";
    payload = new byte[length];
    if (ReadFull(stream, payload, (int)length) < length) return "short";
    return null;
  }

  static int ReadFull(Stream stream, byte[] buffer, int count) {
    int total = 0;
    try {
      while (total < count) {
        int read = stream.Read(buffer, total, count - total);
        if (read <= 0) break;
        total += read;
      }
    } catch (Exception) { }
    return total;
  }

  static byte[] Frame(byte[] payload) {
    byte[] frame = new byte[payload.Length + 4];
    int length = payload.Length;
    frame[0] = (byte)length; frame[1] = (byte)(length >> 8); frame[2] = (byte)(length >> 16); frame[3] = (byte)(length >> 24);
    Buffer.BlockCopy(payload, 0, frame, 4, length);
    return frame;
  }

  static byte[] Encode(string text) { return Frame(Encoding.UTF8.GetBytes(text)); }

  static void ToDesktop(byte[] frame) {
    try { lock (pipeLock) { pipe.Write(frame, 0, frame.Length); pipe.Flush(); } } catch (Exception) { }
  }

  // Chrome closes the port on a larger message; Desktop keeps its own messages small, so this only drops a broken one.
  static void ToChrome(byte[] payload) {
    if (payload.Length > MaxToChrome) return;
    byte[] frame = Frame(payload);
    try { lock (outLock) { stdout.Write(frame, 0, frame.Length); stdout.Flush(); } } catch (Exception) { }
  }

  static int Finish(int code, string status) {
    lock (stateLock) {
      if (ended) return code;
      ended = true;
    }
    if (status != null) ToChrome(Encoding.UTF8.GetBytes("{\"t\":\"host\",\"status\":" + Quote(status) + "}"));
    // The pipe is not disposed here: another thread may be blocked reading it, and closing a handle under a synchronous read can
    // wait forever on Windows. Leaving the process closes every handle.
    Environment.Exit(code);
    return code;
  }

  static string NewNonce() {
    byte[] bytes = new byte[32];
    using (RandomNumberGenerator random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
    return ToHex(bytes);
  }

  static string ProofOf(byte[] secret, string who, string nonce) {
    using (HMACSHA256 hmac = new HMACSHA256(secret)) return ToHex(hmac.ComputeHash(Encoding.UTF8.GetBytes(who + ":" + nonce)));
  }

  static bool SameProof(string expected, string given) {
    if (given == null || given.Length != expected.Length || !Regex.IsMatch(given, "^[0-9a-f]+$")) return false;
    int difference = 0;
    for (int i = 0; i < expected.Length; i++) difference |= expected[i] ^ given[i];
    return difference == 0;
  }

  static string ToHex(byte[] bytes) {
    StringBuilder text = new StringBuilder(bytes.Length * 2);
    foreach (byte item in bytes) text.Append(item.ToString("x2"));
    return text.ToString();
  }

  static byte[] FromHex(string text) {
    byte[] bytes = new byte[text.Length / 2];
    for (int i = 0; i < bytes.Length; i++) bytes[i] = Convert.ToByte(text.Substring(i * 2, 2), 16);
    return bytes;
  }

  // Only nonces, proofs, statuses and the checked origin are quoted here: none holds a quote or a backslash.
  static string Quote(string text) { return "\"" + text + "\""; }
}
