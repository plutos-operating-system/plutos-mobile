// Starts the real thing: plutos-relay (from its git tag), pikko-linkd (from a
// plutos-os checkout, PLUTOS_OS_DIR) and a pretend agentd, and talks to the
// link's local control socket the way Settings does.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { FakeAgentd } from "./fake-agentd";

// This repository's root.
const phoneDir = resolve(__dirname, "../..");
export const RELAY_TAG = "v0.1.0";
const RELAY_REPO = "https://github.com/plutos-operating-system/plutos-relay";

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  execFileSync(cmd, args, { cwd, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, ...env } });
}

/** plutos-relay: PLUTOS_RELAY_BIN, or built from the v0.1.0 tag in a cache folder. */
export function relayBinary(): string {
  if (process.env.PLUTOS_RELAY_BIN) return process.env.PLUTOS_RELAY_BIN;
  const src = process.env.PLUTOS_RELAY_DIR ?? join(phoneDir, ".cache", "plutos-relay");
  if (!existsSync(join(src, "Cargo.toml"))) {
    mkdirSync(dirname(src), { recursive: true });
    run("git", ["clone", "--depth", "1", "--branch", RELAY_TAG, RELAY_REPO, src], phoneDir);
  }
  const target = join(phoneDir, ".cache", "relay-target");
  run("cargo", ["build", "--release", "--locked"], src, { CARGO_TARGET_DIR: target });
  return join(target, "release", "plutos-relay");
}

/** The core/ workspace of the plutos-os checkout in PLUTOS_OS_DIR. */
function coreDir(): string {
  const os = process.env.PLUTOS_OS_DIR;
  if (!os) {
    throw new Error(
      "PLUTOS_OS_DIR is not set: point it at a plutos-os checkout (https://github.com/plutos-operating-system/plutos-os), or set PIKKO_LINKD_BIN to a built pikko-linkd",
    );
  }
  const core = join(resolve(os), "core");
  if (!existsSync(join(core, "pikko-link", "Cargo.toml"))) {
    throw new Error(`PLUTOS_OS_DIR (${os}) does not look like a plutos-os checkout: no core/pikko-link/Cargo.toml`);
  }
  return core;
}

/** pikko-linkd with the test-only file secret store. */
export function linkBinary(): string {
  if (process.env.PIKKO_LINKD_BIN) return process.env.PIKKO_LINKD_BIN;
  const core = coreDir();
  const target = process.env.CARGO_TARGET_DIR ?? join(phoneDir, ".cache", "link-target");
  run("cargo", ["build", "-p", "pikko-link", "--features", "test-hooks", "--bin", "pikko-linkd", "--locked"], core, { CARGO_TARGET_DIR: target });
  return join(target, "debug", "pikko-linkd");
}

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => res(p));
    });
    s.on("error", rej);
  });
}

async function waitFor(what: string, f: () => Promise<boolean> | boolean, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (await f()) return;
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

export class Rig {
  relayUrl = "";
  agentd!: FakeAgentd;
  private dir = "";
  private procs: ChildProcess[] = [];
  private controlPath = "";
  private linkBin = "";
  private linkd: ChildProcess | null = null;
  private logFile?: string;
  log = "";

  /** logFile, if given, gets the link's own log as it is written (not buffered by jest). */
  static async start(opts: { logFile?: string } = {}): Promise<Rig> {
    const rig = new Rig();
    rig.logFile = opts.logFile;
    const relayBin = relayBinary();
    rig.linkBin = linkBinary();
    rig.dir = mkdtempSync(join(tmpdir(), "plutos-interop-"));
    const port = await freePort();
    rig.relayUrl = `ws://127.0.0.1:${port}`;
    rig.track(spawn(relayBin, ["--bind", `127.0.0.1:${port}`], { stdio: "ignore" }));
    await waitFor("the relay", async () => (await fetch(`http://127.0.0.1:${port}/healthz`)).ok);

    rig.agentd = new FakeAgentd(join(rig.dir, "agentd.sock"));
    await rig.agentd.listen();

    mkdirSync(join(rig.dir, "config", "pikko"), { recursive: true });
    writeFileSync(join(rig.dir, "config", "pikko", "phone-control-on"), "");
    rig.controlPath = join(rig.dir, "link.sock");
    await rig.startLink();
    return rig;
  }

  private track(p: ChildProcess) {
    this.procs.push(p);
  }

  /** Starts the link. It knows the phones it was paired with before. */
  async startLink() {
    const subscribed = () => this.agentd.seen.filter((r) => r.type === "subscribe").length;
    const before = subscribed();
    const linkd = spawn(this.linkBin, ["--relay", this.relayUrl, "--agentd-socket", this.agentd.path, "--control-socket", this.controlPath, "--name", "Test PC"], {
      env: { ...process.env, XDG_CONFIG_HOME: join(this.dir, "config"), PIKKO_LINK_SECRET_FILE: join(this.dir, "secrets.json") },
      stdio: ["ignore", "pipe", "pipe"],
    });
    linkd.stderr?.on("data", (d) => {
      this.log += d;
      if (this.logFile) appendFileSync(this.logFile, d);
    });
    this.linkd = linkd;
    this.track(linkd);
    await waitFor("the link's control socket", async () => (await this.control({ cmd: "phones" })).ok === true);
    // Let the link subscribe to agentd.
    await waitFor("the link to subscribe", () => subscribed() > before);
  }

  /** Ends the link: SIGTERM as at a shutdown, SIGKILL without a word. */
  async stopLink(signal: "SIGTERM" | "SIGKILL") {
    const linkd = this.linkd;
    if (!linkd || linkd.exitCode !== null || linkd.signalCode !== null) return;
    const gone = new Promise((r) => linkd.once("exit", r));
    linkd.kill(signal);
    await gone;
  }

  /** The fragment of the pairing QR (starts a new pairing). */
  async qrFragment(): Promise<string> {
    const info = await this.control({ cmd: "pair_start" });
    if (!info.ok) throw new Error(`pair_start failed: ${JSON.stringify(info)}`);
    return info.fragment as string;
  }

  /** Allow the pairing request that shows this code. */
  async allow(code: string): Promise<boolean> {
    return (await this.control({ cmd: "pair_allow", code })).ok === true;
  }

  /** Remove a paired phone on the computer. */
  async remove(phoneId: string): Promise<boolean> {
    return (await this.control({ cmd: "remove", id: phoneId })).ok === true;
  }

  /** One JSON line to the control socket and its one-line answer. */
  control(cmd: Record<string, unknown>): Promise<Record<string, any>> {
    return new Promise((res, rej) => {
      const s = connect(this.controlPath);
      let buf = "";
      s.on("data", (d) => {
        buf += d.toString();
        if (buf.includes("\n")) {
          s.end();
          res(JSON.parse(buf));
        }
      });
      s.on("error", rej);
      s.write(JSON.stringify(cmd) + "\n");
    });
  }

  async stop() {
    for (const p of this.procs.reverse()) p.kill("SIGTERM");
    await this.agentd?.close();
    rmSync(this.dir, { recursive: true, force: true });
  }
}

export { waitFor };
