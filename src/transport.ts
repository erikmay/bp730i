import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

export type Transport =
  | { readonly kind: "cups"; readonly queue: string }
  | { readonly kind: "tcp"; readonly host: string; readonly port: number }
  | { readonly kind: "file"; readonly path: string };

export const DEFAULT_QUEUE = "BP730i_RAW";
export const DEFAULT_TCP_PORT = 9100;
/** The generic PPD shipped with macOS. With `-o raw` CUPS passes the job bytes through unchanged. */
export const MACOS_GENERIC_PPD =
  "/System/Library/Frameworks/ApplicationServices.framework/Versions/A/Frameworks/PrintCore.framework/Versions/A/Resources/Generic.ppd";

export function describe(t: Transport): string {
  switch (t.kind) {
    case "cups":
      return `CUPS queue ${t.queue}`;
    case "tcp":
      return `tcp://${t.host}:${t.port}`;
    case "file":
      return t.path === "-" ? "stdout" : `file ${t.path}`;
  }
}

function runCommand(
  command: string,
  args: string[],
  input?: Uint8Array,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.on("error", reject);
    child.on("close", (code, signal) => {
      resolve({
        exitCode: code ?? (signal ? 1 : 0),
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
      });
    });
    if (input !== undefined && child.stdin) {
      child.stdin.on("error", () => undefined);
      child.stdin.end(input);
    }
  });
}

function writeStdout(data: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    process.stdout.write(data, (err) => (err ? reject(err) : resolve()));
  });
}

export async function send(t: Transport, data: Uint8Array, title = "bp730i"): Promise<void> {
  switch (t.kind) {
    case "cups": {
      const { exitCode, stderr } = await runCommand("lp", ["-d", t.queue, "-o", "raw", "-t", title], data);
      if (exitCode !== 0)
        throw new Error(`lp failed (${exitCode}): ${stderr.trim()}. Run "bp730i setup" to create the queue.`);
      return;
    }
    case "tcp":
      await exchange(t, data, 0);
      return;
    case "file":
      if (t.path === "-") await writeStdout(data);
      else await writeFile(t.path, data);
      return;
  }
}

/**
 * Sends data over TCP and collects what the printer answers until it has been quiet for
 * `quietMs`. With `quietMs` 0 it only sends.
 */
export async function exchange(
  t: Extract<Transport, { kind: "tcp" }>,
  data: Uint8Array,
  quietMs: number,
  totalMs = 5000,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const { promise: closed, resolve: onClose } = Promise.withResolvers<void>();
  let failure: Error | undefined;
  let isClosed = false;
  let lastData = Date.now();
  const connectTimeoutMs = Math.max(100, Math.min(totalMs, 10_000));

  const socket = await new Promise<ReturnType<typeof createConnection>>((resolve, reject) => {
    const conn = createConnection({ host: t.host, port: t.port });
    const timer = setTimeout(() => {
      conn.destroy();
      reject(new Error(`${t.host}:${t.port} connection timed out after ${connectTimeoutMs} ms`));
    }, connectTimeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      conn.removeListener("connect", onConnect);
      conn.removeListener("error", onConnectError);
    };
    const onConnectError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onConnect = () => {
      cleanup();
      resolve(conn);
    };
    conn.once("error", onConnectError);
    conn.once("connect", onConnect);
  });

  socket.on("data", (chunk: Buffer) => {
    chunks.push(new Uint8Array(chunk));
    lastData = Date.now();
  });
  socket.on("close", () => {
    isClosed = true;
    onClose();
  });
  socket.on("error", (e: Error) => {
    failure = e;
  });

  try {
    const writeTimeoutMs = Math.max(totalMs, 30_000 + data.length / 10);
    if (data.length > 0) {
      await new Promise<void>((resolve, reject) => {
        if (failure || isClosed) {
          reject(
            new Error(`${t.host}:${t.port} closed the connection before sending ${data.length} bytes`, {
              cause: failure,
            }),
          );
          return;
        }
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error(`${t.host}:${t.port} did not accept data in time (${data.length} bytes)`));
        }, writeTimeoutMs);
        const onWriteError = (err: Error) => {
          cleanup();
          reject(
            new Error(`${t.host}:${t.port} closed the connection while sending ${data.length} bytes`, { cause: err }),
          );
        };
        const onPrematureClose = () => {
          cleanup();
          reject(
            new Error(`${t.host}:${t.port} closed the connection while sending ${data.length} bytes`, {
              cause: failure,
            }),
          );
        };
        const cleanup = () => {
          clearTimeout(timer);
          socket.removeListener("error", onWriteError);
          socket.removeListener("close", onPrematureClose);
        };
        socket.once("error", onWriteError);
        socket.once("close", onPrematureClose);
        socket.write(data, (err) => {
          cleanup();
          if (err) {
            reject(new Error(`${t.host}:${t.port} failed while sending ${data.length} bytes`, { cause: err }));
          } else if (failure) {
            reject(new Error(`${t.host}:${t.port} failed while sending ${data.length} bytes`, { cause: failure }));
          } else {
            resolve();
          }
        });
      });
    }

    if (quietMs > 0) {
      const start = Date.now();
      lastData = start;
      // oxlint-disable-next-line no-unmodified-loop-condition -- socket event listeners update isClosed and failure during sleep
      while (!isClosed && !failure && Date.now() - start < totalMs && Date.now() - lastData < quietMs) {
        await sleep(20);
      }
    }

    if (!isClosed) {
      socket.end();
      await Promise.race([closed, sleep(1000)]);
    }
    if (failure) {
      throw new Error(`${t.host}:${t.port} connection error`, { cause: failure });
    }
    if (!isClosed) socket.destroy();
    return new Uint8Array(Buffer.concat(chunks));
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

export interface QueueSetup {
  readonly queue: string;
  /** Device URI. When missing, the first USB device that `lpinfo -v` reports with "BP730" in its URI. */
  readonly uri?: string;
  readonly ppd: string;
}

/** Commands that create (or update) the raw CUPS queue. Running them twice gives the same result. */
export async function queueSetupCommands(setup: QueueSetup): Promise<string[][]> {
  const uri = setup.uri ?? (await findUsbUri());
  return [
    ["lpadmin", "-p", setup.queue, "-E", "-v", uri, "-P", setup.ppd, "-D", "Labelident BP730i (raw)"],
    ["cupsenable", setup.queue],
    ["cupsaccept", setup.queue],
  ];
}

async function findUsbUri(): Promise<string> {
  const { exitCode, stdout } = await runCommand("lpinfo", ["-v"]);
  if (exitCode !== 0) throw new Error("lpinfo -v failed. Pass the device URI with --uri.");
  const uri = stdout
    .split("\n")
    .map((l) => l.trim().split(/\s+/)[1] ?? "")
    .find((u) => u.startsWith("usb:") && /BP730/i.test(u));
  if (!uri)
    throw new Error("No BP730i USB device found by lpinfo -v. Connect and power on the printer, or pass --uri.");
  return uri;
}
