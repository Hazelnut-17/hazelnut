// `hazelnut doctor` — the environment checkup: is THIS machine/app dir ready to run a Hazelnut app?
// Checks the runtime + supporting kit (Deno line, lock discipline, cron flag, node_modules mode, pin
// resolution, Postgres floor + pgvector), NOT the app's correctness — that is `hazelnut verify`'s job.
import {
  APP_DEPENDENCY_PINS,
  DENO_TESTED_LINE,
  FRAMEWORK_VERSION,
} from "../core/version.ts";
import { denoDirOnPath } from "../core/run-grant.ts";
// the named-grant PATH facts live in a leaf `data/` can reach too (core/run-grant.ts); doctor is the door
// that REPORTS them, not the only door that fails on them.
export {
  launchBlockedByPath,
  namedRunGrantBlockedMessage,
} from "../core/run-grant.ts";
import { certifiedCore } from "../core/module-pins.ts";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { APP_SOURCE_EXTS, isDenoWorkspaceMember } from "../core/app-walk.ts";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  resolveSourceImport,
  type SourceImportMap,
} from "../core/source-import-map.ts";
import { SourceAst } from "../invariants/source-ast.ts";
import {
  collectFrameworkVersionLiterals,
  FRAMEWORK_VERSION_LITERAL,
  normalizeFrameworkPin,
  stripJsoncComments,
} from "../core/framework-literals.ts";

export type DoctorStatus = "ok" | "warn" | "fail";

/** Every id a check can report. A finding's `id` is typed to it, so a new check joins the roster to
 *  compile, and the reference page's table is held equal to the roster. */
export const DOCTOR_CHECK_IDS = [
  "deno/version",
  "env/path-shape",
  "supply-chain/lock",
  "config/deno-json",
  "config/dependency-age",
  "tasks/least-privilege",
  "dockerfile/least-privilege",
  "tasks/unstable-cron",
  "config/node-modules",
  "pin/resolves",
  "pin/portable",
  "pin/certified",
  "pin/dependencies",
  "pin/version-coherent",
  "lint/static-rung",
  "db/postgres",
  "db/pgvector",
] as const;

export type DoctorCheckId = (typeof DOCTOR_CHECK_IDS)[number];

export interface DoctorFinding {
  readonly id: DoctorCheckId;
  readonly status: DoctorStatus;
  readonly detail: string;
  readonly fix?: string; // present on warn/fail — the one action that clears it
}

/** Everything the checks read from the world, injectable so every path is unit-testable. */
export interface DoctorProbes {
  readonly denoVersion: string; // Deno.version.deno
  /** The PATH env verbatim — empty string when unset. Without the running deno's own directory on
   *  it, named `--allow-run=deno` grants cannot resolve (`hazelnut launch`'s serve lane). */
  readonly pathEnv: string;
  readonly denoJson: string | null; // the config file's content, null when absent
  readonly workspaceRoot?: { readonly path: string; readonly text: string };
  readonly readImportMap?: (path: string) => string | null;
  /** package.json scripts are `deno task` fallbacks; null when absent, undefined for older/injected callers. */
  readonly packageJson?: string | null;
  /** Which spelling was actually read — `deno.json` or `deno.jsonc`. Deno resolves either; a remedy that
   *  names the other sends the reader hunting a file that is not there. */
  readonly denoJsonName: string;
  readonly lockExists: boolean; // ./deno.lock on disk
  /** What git says about `deno.lock`, from `lockStateFromPorcelain`. `"denied"` is its own state, not a
   *  null: the emitted `doctor` task grants `--allow-run=deno`, so the probe this check turns on used to
   *  fail NotCapable and land in the same bucket as "no repo" — reported ok, for every consumer, always. */
  readonly lockTracked: LockState;
  readonly databaseUrl: string | undefined; // env DATABASE_URL
  /** Connect + inspect; null when databaseUrl is unset. `error` carries a connect/query failure. */
  readonly pg:
    | { serverVersion: string; hasVector: boolean }
    | { error: string }
    | null;
  /** Extra files to scan for `jsr:@hazelnut/core@<version>` literals (app.test.ts, …). Absent → deno.json only. */
  readonly sources?: Readonly<Record<string, string>>;
  /**
   * Seats that were present but did not open. Absent means the caller did not report a read failure.
   * A missing file is not an entry here — `NotFound` stays the absent-file ok.
   */
  readonly unreadable?: readonly string[];
}

/** Deno line check: 1.x is below the boot floor (createApp refuses); a 2.x line other than the tested
 *  one runs but is unverified — the framework CI pins `v<DENO_TESTED_LINE>.x`. */
function checkDeno(version: string): DoctorFinding {
  const major = Number(version.split(".")[0]);
  if (!(major >= 2)) {
    return {
      id: "deno/version",
      status: "fail",
      detail:
        `Deno ${version} is below the 2.x floor — createApp refuses at boot`,
      fix: `install Deno ${DENO_TESTED_LINE}.x (the framework's tested line)`,
    };
  }
  const line = version.split(".").slice(0, 2).join(".");
  if (line !== DENO_TESTED_LINE) {
    return {
      id: "deno/version",
      status: "warn",
      detail:
        `Deno ${version} runs, but the framework is tested against ${DENO_TESTED_LINE}.x — this line is unverified`,
      fix: `pin Deno ${DENO_TESTED_LINE}.x for parity with framework CI`,
    };
  }
  return {
    id: "deno/version",
    status: "ok",
    detail: `Deno ${version} (tested line ${DENO_TESTED_LINE}.x)`,
  };
}

/** String task commands. Deno tasks override same-named package scripts, matching `deno task`. */
function stringTaskMap(raw: unknown): Record<string, string> {
  if (raw === null || typeof raw !== "object") return {};
  return Object.fromEntries(
    Object.entries(raw).filter((entry): entry is [string, string] =>
      typeof entry[1] === "string"
    ),
  );
}

/** Effective task commands, or `unreadable` when a present config cannot be parsed.
 *  A comment is not a task: the named-grant scan must not read the raw file text. */
function effectiveTaskCommands(
  denoJson: string | null,
  packageJson: string | null | undefined,
): { readonly commands: readonly string[]; readonly unreadable: boolean } {
  let unreadable = false;
  let denoTasks: Record<string, string> = {};
  if (denoJson !== null) {
    try {
      const cfg = parseDenoConfig(denoJson) as { tasks?: unknown };
      denoTasks = stringTaskMap(cfg.tasks);
    } catch {
      unreadable = true;
    }
  }
  let packageScripts: Record<string, string> = {};
  if (packageJson != null) {
    try {
      const pkg = JSON.parse(packageJson) as { scripts?: unknown };
      packageScripts = stringTaskMap(pkg.scripts);
    } catch {
      unreadable = true;
    }
  }
  return {
    commands: Object.values({ ...packageScripts, ...denoTasks }),
    unreadable,
  };
}

/** The running deno's own directory is not on PATH — the common cause is an MSYS shell (git-bash),
 *  whose converted PATH drops `~/.deno/bin`. Named `--allow-run=deno` grants cannot resolve there.
 *  A bare `--allow-run` (Windows class B) does not need that lookup, so launch/migrate are not blocked.
 *  The grant is read from the effective task commands, including package.json fallbacks. */
export function checkPathShape(
  pathEnv: string,
  execPath = Deno.execPath(),
  os: typeof Deno.build.os = Deno.build.os,
  denoJson: string | null = null,
  packageJson: string | null = null,
): DoctorFinding[] {
  if (denoDirOnPath(pathEnv, execPath, os)) {
    return [{
      id: "env/path-shape",
      status: "ok",
      detail: "the running deno's directory is on PATH",
    }];
  }
  const tasks = effectiveTaskCommands(denoJson, packageJson);
  const namedGrant = tasks.commands.some((command) =>
    command.includes("--allow-run=")
  );
  if (
    !tasks.unreadable && !namedGrant &&
    (denoJson !== null || packageJson !== null)
  ) {
    return [{
      id: "env/path-shape",
      status: "ok",
      detail:
        "the running deno's directory is not on PATH; this app's tasks use a bare `--allow-run`, so name resolution does not block launch or migrate",
    }];
  }
  return [{
    id: "env/path-shape",
    status: "warn",
    detail:
      "the running deno's directory is not on PATH — named `--allow-run=deno` grants cannot resolve, so a task that still names deno will refuse its child spawn (NotCapable). An MSYS shell (git-bash) is the common cause: its converted PATH drops the deno directory",
    fix:
      "run from a shell whose PATH carries the deno directory (native PowerShell/cmd, or export PATH to include it), or widen named run grants to a bare `--allow-run`",
  }];
}

/** `exists` alone certifies NOTHING: resolving this CLI's own imports writes deno.lock, so the file is
 *  on disk by the time any check reads it — and the mtime moves on every run, so it cannot separate
 *  "created just now" from "already here". Being TRACKED is the one state this process cannot manufacture,
 *  so it is the only `ok`. */
/** What git knows about `deno.lock`. `true` is the ONLY clean state: a lock that exists, is tracked, and
 *  matches the commit. Anything else is a supply-chain fact the reader has not been told. */
export type LockState =
  | boolean
  | "modified"
  | "ignored"
  | "no-git"
  | "denied";

/**
 * `git status --porcelain --untracked-files=all --ignored=matching -- deno.lock` → a `LockState`.
 *
 * `git ls-files --error-unmatch` used to answer this, and it answers the WRONG QUESTION: it reports the
 * INDEX ENTRY, which survives both deleting the file and rewriting it. Since doctor's own module resolution
 * regenerates a missing lock before any check reads it, deleting `deno.lock` and running `doctor` reported
 * `present and committed` for a lock that git called ` M` — the one verdict worse than no verdict.
 */
export function lockStateFromPorcelain(
  code: number,
  stdout: string,
): LockState {
  if (code !== 0) return "no-git";
  const line = stdout.split("\n").find((l) => l.trim() !== "");
  if (line === undefined) return true; // tracked, and identical to the commit
  const xy = line.slice(0, 2);
  if (xy === "??") return false; // in the tree, in no commit
  if (xy === "!!") return "ignored"; // can never BE committed
  return "modified"; // tracked, and not what the commit holds
}

function checkLock(
  exists: boolean,
  tracked: LockState,
): DoctorFinding {
  if (!exists) {
    return {
      id: "supply-chain/lock",
      status: "warn",
      detail: "no deno.lock — dependency hashes are unbounded until one exists",
      fix:
        "restore the committed lock if the dependency inputs are unchanged. To rebuild it, run the app's CI with a writable lockfile, review and commit deno.lock, then repeat the checks with it frozen",
    };
  }
  if (tracked === "denied") {
    return {
      id: "supply-chain/lock",
      status: "warn",
      detail:
        "deno.lock is present, but this task cannot ask git whether it is committed — so nothing here verified it",
      fix:
        "widen the doctor task to `--allow-run=deno,deno.exe,git`, then re-run",
    };
  }
  if (tracked === "no-git") {
    return {
      id: "supply-chain/lock",
      status: "warn",
      detail:
        "deno.lock is present but this tree is not a git repo — nothing records that it predates this run, and teammates get no shared hashes",
      fix: "git init && git add deno.lock && git commit",
    };
  }
  if (tracked === false) {
    return {
      id: "supply-chain/lock",
      status: "warn",
      detail:
        "deno.lock exists but is not committed — CI and teammates cannot verify the recorded hashes",
      fix: "git add deno.lock && git commit",
    };
  }
  if (tracked === "ignored") {
    return {
      id: "supply-chain/lock",
      status: "warn",
      detail:
        "deno.lock is gitignored — it can never reach a commit, so CI and teammates resolve their own hashes",
      fix:
        "drop deno.lock from .gitignore, then git add deno.lock && git commit",
    };
  }
  if (tracked === "modified") {
    return {
      id: "supply-chain/lock",
      status: "warn",
      detail:
        "deno.lock differs from the committed one — the hashes CI verifies are not the hashes on disk (deleting the lock regenerates it silently, which is how this reads clean)",
      fix:
        "git diff deno.lock to see what moved, then commit it or git restore deno.lock",
    };
  }
  return {
    id: "supply-chain/lock",
    status: "ok",
    detail: "deno.lock present and committed",
  };
}

/** Whether the app's CLI tasks run a hazelnut CLI entry that carries a lint rung — the full build
 *  (`hazelnut.ts`, the full plugin) or the core build (`hazelnut-core.ts`, the safety floor). A build
 *  fact about which CLI this app invokes, and nothing more: it says which verbs the app can run, NEVER
 *  whether a plugin file exists. A report that reads it as the latter tells the reader a filesystem fact it
 *  never looked at. Core was excluded here while its scaffold shipped no lint plugin; it ships the floor now. */
export function ambientRungAvailable(
  tasks: Readonly<Record<string, string>>,
): boolean {
  const hop = /(?:^|[\s;&|])deno task ([a-zA-Z0-9:_-]+)/g;
  const bodies = new Set<string>(Object.values(tasks));
  for (const t of Object.values(tasks)) {
    for (const m of t.matchAll(hop)) {
      const next = tasks[m[1]!];
      if (next !== undefined) bodies.add(next);
    }
  }
  return [...bodies].some((t) =>
    /\/cli\/hazelnut(-core)?\.ts(\s|$)/.test(t) ||
    /(?:jsr:|npm:|https:)\S*\/cli(\s|$)/.test(t) ||
    /(?:^|\s)hazelnut(\s|$)/.test(t)
  );
}

/** Resolves an app-declared specifier against an ABSOLUTE app dir, or `null` when it is not a local file.
 *  `absDir` must be absolute: resolving `../../src/x.ts` against a relative `.` silently walks off the root
 *  and yields a path that matches nothing — a wrong answer that reads as "the rung is not wired". */
export function resolvePluginSpecifier(
  spec: string,
  absDir: string,
): string | null {
  try {
    // one comparison frame across platforms: forward slashes, a drive-absolute Windows path keeping its
    // drive (`X:/…`) the way a POSIX path keeps its leading `/`
    if (spec.startsWith("file:")) {
      return fileURLToPath(new URL(spec)).replaceAll("\\", "/");
    }
    const isAbs = (p: string) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p);
    if (!spec.startsWith(".") && !isAbs(spec)) return null; // a bare/registry specifier
    if (!isAbs(absDir) && !isAbs(spec)) return null;
    const base = isAbs(spec)
      ? spec.replaceAll("\\", "/")
      : `${absDir.replace(/\/+$/, "")}/${spec}`;
    // normalize `a/./b` and `a/b/../c` without touching the filesystem
    const parts: string[] = [];
    let drive = "";
    for (const seg of base.split("/")) {
      if (seg === "" || seg === ".") continue;
      if (seg === "..") parts.pop();
      else if (/^[A-Za-z]:$/.test(seg)) drive = seg;
      else parts.push(seg);
    }
    return drive !== "" ? `${drive}/${parts.join("/")}` : `/${parts.join("/")}`;
  } catch {
    return null;
  }
}

/** The app dir every doctor path resolves against. doctor reads the app's config from its cwd, so its
 *  specifiers are all app-relative; comparing two of them under ONE sentinel root is dir-free and exact,
 *  where a real cwd would make the IDENTITY answer depend on where the verb was invoked from. It is a
 *  comparison frame and NEVER a probe frame — see `pinnedPluginSpecifier`. */
const DOCTOR_ROOT = "/__app__";

/** A pin that names something on disk, in the frame it was written in; `null` for a published specifier,
 *  which has no path to probe. `file:` is absolutised because a URL is not a path. */
function localPinPath(pin: string): string | null {
  if (pin.startsWith("file:")) {
    try {
      return fileURLToPath(new URL(pin)).replaceAll("\\", "/");
    } catch {
      return null;
    }
  }
  // a Windows pin is drive-absolute; separator normalisation stays Windows-only because `\` is a
  // legal filename character on POSIX
  const win = Deno.build.os === "windows";
  return pin.startsWith("/") || pin.startsWith("./") || pin.startsWith("../") ||
      (win && /^[A-Za-z]:[\\/]/.test(pin))
    ? (win ? pin.replaceAll("\\", "/") : pin)
    : null;
}

/**
 * The lint plugin the APP'S OWN framework pin carries, AS THE PIN SPELLS IT, or `null` when no pin names a
 * plugin file that exists.
 *
 * The fact both rung reporters need: `lint.plugins` naming a file with the right path TAIL says nothing,
 * since an app's own same-named file satisfies that while exporting no rules. What the app's pin carries is
 * derivable from the pin, so it is derived — ONCE, here.
 *
 * The answer is a PATH in the app's own frame and `exists` is the CALLER's, because the two callers probe
 * from different places: `doctor` runs with the app dir as cwd, so a relative path resolves itself; the
 * shield holds an absolute app dir and resolves before probing. Resolving here against a sentinel root and
 * probing THAT is what made every relative pin — the vendored `./.hazelnut/modules` shape `pin/portable`
 * recommends, and both shipped examples — answer `null`, dropping `lint/static-rung` from the report.
 */
export function pinnedPluginSpecifiers(
  imports: Readonly<Record<string, string>>,
  exists: (spec: string) => boolean,
): string[] {
  for (const key of ["hazelnut", "hazelnut/", "@hazelnut/core"]) {
    const pin = imports[key];
    if (pin === undefined) continue;
    // the pin is the framework `src/` dir, spelled either as the dir itself (`<pin>/`) or as a module
    // inside it (`<pin>/mod-core.ts`) — both scaffold shapes, one rule. Separators normalise first:
    // a Windows pin's `\mod-core.ts` tail is invisible to the module-strip regex.
    const norm = Deno.build.os === "windows" ? pin.replaceAll("\\", "/") : pin;
    const dir = norm.replace(/\/+$/, "").replace(/\/[^/]*\.[cm]?[jt]s$/, "");
    // BOTH hazelnut plugins a pin can carry: the full plugin and the safety FLOOR. A source
    // tree carries both; a core artifact only the floor. An app wires ONE, so doctor must accept either. one
    // call decides each: a published specifier drops out, and a `file:` URL becomes the path a filesystem
    // probe can take — `Deno.lstatSync("file:///…")` reads that string as a relative path.
    const found: string[] = [];
    for (const rel of ["verify/lint-plugin.ts", "invariants/lint-floor.ts"]) {
      const spec = localPinPath(`${dir}/${rel}`);
      if (spec !== null && exists(spec)) found.push(spec);
    }
    if (found.length > 0) return found; // the first pin key that resolves is the app's framework home
  }
  return [];
}

/** The package `./lint` export a registry pin carries. Not a filesystem path — the shield's
 *  `pinnedPluginSpecifier` stays disk-only, so a published specifier still answers `null` there.
 *  Doctor uses this for identity against `lint.plugins`. */
export function registryLintSpecifiers(
  imports: Readonly<Record<string, string>>,
): string[] {
  for (const key of ["hazelnut", "hazelnut/", "@hazelnut/core"]) {
    const pin = imports[key];
    if (pin === undefined) continue;
    const norm = Deno.build.os === "windows" ? pin.replaceAll("\\", "/") : pin;
    if (!/^(?:jsr:|npm:|https?:)/.test(norm)) continue;
    const dir = norm.replace(/\/+$/, "").replace(/\/[^/]*\.[cm]?[jt]s$/, "");
    return [`${dir}/lint`];
  }
  return [];
}

/** The primary hazelnut plugin a pin carries — the full plugin when present, else the floor. Kept for the
 *  rung shield, which wants one specifier; `doctor` uses the plural form to accept either wired plugin. */
export function pinnedPluginSpecifier(
  imports: Readonly<Record<string, string>>,
  exists: (spec: string) => boolean,
): string | null {
  return pinnedPluginSpecifiers(imports, exists)[0] ?? null;
}

/** Published `@hazelnut/<module>@<version>` specifiers — `jsr:` or `https://jsr.io/`.
 *  The version keeps its pre-release and build suffix. Stopping at `x.y.z` made
 *  `0.18.4-rc.1` certify as `0.18.4`. */
const JSR_HAZELNUT =
  /^(?:jsr:\/?@hazelnut\/([a-z-]+)@|https:\/\/jsr\.io\/@hazelnut\/([a-z-]+)\/)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)(?:\/|$)/;

function publishedHazelnutPin(
  spec: string,
): { name: string; version: string } | null {
  const m = JSR_HAZELNUT.exec(spec);
  if (m === null) return null;
  const name = m[1] ?? m[2];
  const version = m[3];
  if (name === undefined || version === undefined) return null;
  return { name, version };
}

function checkCertifiedPins(
  specifiers: readonly string[],
): DoctorFinding {
  const pins: Array<{ name: string; version: string }> = [];
  for (const spec of specifiers) {
    const pin = publishedHazelnutPin(spec);
    if (pin !== null) pins.push(pin);
  }
  const modules = pins.filter((p) => p.name !== "core");
  if (modules.length === 0) {
    return {
      id: "pin/certified",
      status: "ok",
      detail: "no published capability-module pins",
    };
  }
  const cores = [
    ...new Set(pins.filter((p) => p.name === "core").map((p) => p.version)),
  ];
  if (cores.length !== 1) {
    return {
      id: "pin/certified",
      status: "fail",
      detail: cores.length === 0
        ? "a published capability module is pinned, but `@hazelnut/core` is not a published specifier — the pair cannot be certified"
        : `imports pin more than one @hazelnut/core version (${
          cores.join(", ")
        })`,
      fix:
        "pin exactly one `jsr:@hazelnut/core@<version>` and a module version certified against it",
    };
  }
  const core = cores[0]!;
  const seen = new Map<string, string>();
  for (const p of modules) {
    const prev = seen.get(p.name);
    if (prev !== undefined && prev !== p.version) {
      return {
        id: "pin/certified",
        status: "fail",
        detail:
          `imports pin @hazelnut/${p.name} at both ${prev} and ${p.version}`,
        fix: `pin exactly one version of @hazelnut/${p.name}`,
      };
    }
    seen.set(p.name, p.version);
    const want = certifiedCore(p.name, p.version);
    if (want === null) {
      return {
        id: "pin/certified",
        status: "fail",
        detail:
          `@hazelnut/${p.name}@${p.version} is not a certified module version`,
        fix:
          "pin a module version from the release that certified it against your core pin",
      };
    }
    if (want !== core) {
      return {
        id: "pin/certified",
        status: "fail",
        detail:
          `@hazelnut/${p.name}@${p.version} is certified against @hazelnut/core@${want}, not @${core}`,
        fix:
          `pin jsr:@hazelnut/core@${want} (or a module version certified against ${core})`,
      };
    }
  }
  return {
    id: "pin/certified",
    status: "ok",
    detail:
      `${seen.size} published module pin(s) certified against core ${core}`,
  };
}

type PinImportConfig = Omit<SourceImportMap, "base"> & {
  readonly importMap?: string;
};

function readPinImportMap(
  config: PinImportConfig,
  base: string,
  read: DoctorProbes["readImportMap"],
): SourceImportMap | null {
  if (config.importMap === undefined) {
    return { ...config, base, expandPackagePrefixes: true };
  }
  try {
    const url = new URL(config.importMap, base);
    if (url.protocol !== "file:") return null;
    const text = read?.(fileURLToPath(url));
    if (text == null) return null;
    const map = parseDenoConfig(text) as PinImportConfig | null;
    return map && typeof map === "object" && !Array.isArray(map)
      ? { imports: map.imports, scopes: map.scopes, base: url.href }
      : null;
  } catch {
    return null;
  }
}

function checkProjectCertifiedPins(
  workspace: unknown,
  sources: Readonly<Record<string, string>>,
  unreadable: readonly string[],
  maps: readonly { map: SourceImportMap | null; path: string }[],
  readImportMap: DoctorProbes["readImportMap"],
): DoctorFinding {
  const cwd = Deno.cwd();
  const projectPath = (path: string) =>
    relative(cwd, resolve(cwd, path)).split(sep).join("/");
  const configBase = (path: string) =>
    pathToFileURL(resolve(cwd, dirname(path)) + sep).href;
  const unchecked: string[] = [];
  const rootLayers = maps.map(({ map, path }) => {
    if (map === null) unchecked.push(path);
    return map;
  });
  const scopes = new Map<string, {
    path: string;
    config: PinImportConfig | null;
    files: Map<string, string>;
  }>();
  const root = { path: "", config: null, files: new Map<string, string>() };
  // Select Deno's preferred config, including a higher-precedence read failure.
  for (
    const path of [...new Set([...Object.keys(sources), ...unreadable])].sort()
  ) {
    const match = /^(.+)\/deno\.jsonc?$/.exec(projectPath(path));
    const dir = match?.[1];
    if (dir === undefined || dir.startsWith("../") || scopes.has(dir)) continue;
    const scope = {
      path,
      config: null as PinImportConfig | null,
      files: new Map<string, string>(),
    };
    scopes.set(dir, scope);
    if (!isDenoWorkspaceMember(workspace, dir)) continue;
    try {
      const text = sources[path];
      if (text !== undefined) {
        scope.config = parseDenoConfig(text) as PinImportConfig | null;
      }
    } catch {
      // Leave the selected config unchecked rather than falling back to deno.jsonc.
    }
    if (scope.config === null) unchecked.push(path);
  }
  const sourceScope = (file: string) => {
    if (file.startsWith("../")) return undefined;
    let dir = dirname(file).split(sep).join("/");
    while (dir !== "." && !scopes.has(dir)) {
      dir = dirname(dir).split(sep).join("/");
    }
    return scopes.get(dir) ?? root;
  };
  for (const path of unreadable) {
    if (!APP_SOURCE_EXTS.some((ext) => path.endsWith(ext))) continue;
    const scope = sourceScope(projectPath(path));
    if (scope === root || scope?.config) unchecked.push(path);
  }
  for (const [path, text] of Object.entries(sources)) {
    if (
      !APP_SOURCE_EXTS.some((ext) => path.endsWith(ext)) ||
      !/\b(?:import|export)\b/.test(text)
    ) continue;
    sourceScope(projectPath(path))?.files.set(path, text);
  }

  let rootFinding: DoctorFinding | undefined;
  let checked = 0;
  for (const scope of [root, ...scopes.values()]) {
    const { path, config, files } = scope;
    if (scope !== root && config === null) continue;
    const layers = config === null ? rootLayers : [
      readPinImportMap(config, configBase(path), readImportMap),
      ...rootLayers,
    ];
    if (layers.some((layer) => layer === null)) {
      if (path && layers[0] === null) unchecked.push(path);
      continue;
    }
    const usable = layers.filter((layer) => layer !== null);
    const mappedImports: Record<string, string> = Object.assign(
      {},
      ...usable.slice().reverse().map((map) => map.imports),
    );
    const specifiers = Object.values(mappedImports);
    const locations: string[] = [];
    for (const [file, text] of files) {
      try {
        const ast = new SourceAst(text, file);
        const referrer = pathToFileURL(resolve(cwd, file)).href;
        for (const node of ast.nodes) {
          const source = node.type === "TSExternalModuleReference"
            ? node.expression
            : [
                "ImportDeclaration",
                "ImportExpression",
                "ExportNamedDeclaration",
                "ExportAllDeclaration",
                "TSImportType",
              ].includes(node.type)
            ? node.source
            : undefined;
          const imported = ast.string(source);
          if (imported === null) continue;
          const resolved = resolveSourceImport(imported, referrer, usable);
          if (resolved !== null && publishedHazelnutPin(resolved) !== null) {
            specifiers.push(resolved);
            if (!locations.includes(file)) locations.push(file);
          }
        }
      } catch {
        unchecked.push(file);
      }
    }
    const finding = checkCertifiedPins(specifiers);
    if (finding.status === "fail") {
      return {
        ...finding,
        detail: (path ? `${path}: ` : "") + finding.detail +
          (locations.length > 0
            ? `; import locations: ${locations.join(", ")}`
            : ""),
      };
    }
    if (scope === root) rootFinding = finding;
    else checked++;
  }
  if (unchecked.length > 0) {
    return {
      id: "pin/certified",
      status: "warn",
      detail: `could not read or parse these files for package certification: ${
        unchecked.join(", ")
      }`,
      fix: "make the listed files readable and valid, then re-run doctor",
    };
  }
  return checked === 0 ? rootFinding! : {
    ...rootFinding!,
    detail:
      `published module pins checked in the app and ${checked} workspace member(s)`,
  };
}

/**
 * `JSON.parse` over an app's deno config text, with `//` and block comments stripped.
 *
 * Deno reads `deno.json` as JSONC — measured — so a plain `JSON.parse` reports a config deno itself accepts
 * as broken, and every check downstream of that parse vanishes from the report. The strip is
 * `stripJsoncComments`, the same one the lint rule and `verify`'s structural check run so the three
 * pin readers cannot disagree about what a comment is.
 */
export function parseDenoConfig(text: string): unknown {
  return JSON.parse(stripJsoncComments(text));
}

/** Deno's default supply-chain age window when `minimumDependencyAge` is unset (24h, in minutes). */
const DEPENDENCY_AGE_DEFAULT_MIN = 24 * 60;

/**
 * Resolve `minimumDependencyAge` (Deno's schema: minutes-number | minutes/ISO-8601-duration/RFC3339-cutoff
 * string | `{ age }`) to a minute count, or `null` when the spelling cannot be evaluated. A value that
 * resolves to `0` — the bare number, `"0"`, `"PT0S"`, a `{ age: 0 }` — means the window is OFF, which the
 * old `=== 0` check read as "in force".
 */
export function resolveMinimumDependencyAgeMinutes(
  value: number | string | { age?: number | string } | undefined,
): number | null {
  if (value === undefined) return DEPENDENCY_AGE_DEFAULT_MIN;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "object") {
    return value.age === undefined
      ? DEPENDENCY_AGE_DEFAULT_MIN
      : resolveMinimumDependencyAgeMinutes(value.age);
  }
  const s = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s); // minutes
  const iso =
    /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/
      .exec(s);
  if (iso && s !== "P" && s !== "PT") {
    const [y, mo, w, d, h, mi, sec] = iso.slice(1).map((x) => Number(x ?? 0));
    // Y / M have no fixed minute length — a nonzero one is well past any plausible window, so saturate.
    if (y! > 0 || mo! > 0) return Number.POSITIVE_INFINITY;
    return w! * 10080 + d! * 1440 + h! * 60 + mi! + sec! / 60;
  }
  const cutoff = rfc3339Cutoff(s);
  if (cutoff !== null) {
    // Measured on Deno 2.9.6: a version is eligible iff its publish time is AT OR BEFORE the cutoff, so
    // a PAST cutoff is a calendar freeze — maximally in force, refusing every release newer than it —
    // and a FUTURE cutoff disables the window until its date arrives. That is the REVERSE of the naive
    // "future = stricter": the old mapping told a freezing operator the window was off and advised
    // widening the very gate they had tightened.
    return cutoff.getTime() > Date.now() ? 0 : Number.POSITIVE_INFINITY;
  }
  return null;
}

/** The RFC3339 cutoff inside a bare string or `{ age }`, the two spellings Deno accepts. */
function dependencyAgeCutoff(
  value: number | string | { age?: number | string } | undefined,
): string | null {
  const raw = typeof value === "string"
    ? value
    : value !== null && typeof value === "object" &&
        typeof value.age === "string"
    ? value.age
    : null;
  if (raw === null) return null;
  const trimmed = raw.trim();
  return rfc3339Cutoff(trimmed) === null ? null : trimmed;
}

/** An RFC3339 cutoff spelling of `minimumDependencyAge`, or null for every other shape. The one reader
 *  for "this value is a date", shared by the resolver and the finding so neither re-derives the other's
 *  parse. Minutes and duration spellings are excluded BEFORE `Date.parse` — it is lenient enough to
 *  take `"0"` for a year, which would reorder the resolver's parse behind its own branches. */
function rfc3339Cutoff(s: string): Date | null {
  if (/^\d+(?:\.\d+)?$/.test(s) || /^P/i.test(s)) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

function dependencyAgeFinding(
  value: number | string | { age?: number | string } | undefined,
): DoctorFinding {
  const minutes = resolveMinimumDependencyAgeMinutes(value);
  if (minutes === null) {
    return {
      id: "config/dependency-age",
      status: "warn",
      detail: `minimumDependencyAge is set to ${
        JSON.stringify(value)
      } — doctor cannot confirm Deno's supply-chain age window is in force`,
      fix:
        "use a plain minute count, an ISO-8601 duration (e.g. P2D), or unset the field for Deno's 24h default",
    };
  }
  // A date spelling is a CUTOFF, not a window width — the finding names what the date does instead of
  // laundering it through the minute buckets, whose "drop the field / set it back to 24" fix would tell
  // a freezing operator to widen the gate they tightened. `{ age: "<date>" }` is the same cutoff.
  const cutoff = dependencyAgeCutoff(value);
  if (cutoff !== null) {
    return rfc3339Cutoff(cutoff)!.getTime() > Date.now()
      ? {
        id: "config/dependency-age",
        status: "warn",
        detail:
          `minimumDependencyAge is the cutoff date ${cutoff} — the supply-chain age window is disabled until that date, then tightens release by release as versions pass it`,
        fix:
          "use a duration (e.g. P1D) for a rolling window, or unset the field for Deno's 24h default — a far-future date pins the window open",
      }
      : {
        id: "config/dependency-age",
        status: "ok",
        detail:
          `minimumDependencyAge is a cutoff date (${cutoff}) — versions published after it are refused: a calendar freeze in force`,
      };
  }
  if (minutes === 0) {
    return {
      id: "config/dependency-age",
      status: "warn",
      detail:
        "minimumDependencyAge resolves to 0 — new dependencies skip Deno's 24h supply-chain age window for the life of this app",
      fix:
        "after deno.lock is warm, drop the field (or set it back to 24) so later adds are aged; keep 0 only while caching a release younger than a day",
    };
  }
  return {
    id: "config/dependency-age",
    status: "ok",
    detail: "dependency age window is in force (or unset — Deno's 24h default)",
  };
}

/** deno.json shape checks: cron flag on serve tasks + node_modules mode + a resolvable framework pin. */
/** True iff a task command runs THIS PROJECT'S source. Every framework-CLI task names the hazelnut entry
 *  (a `hazelnut.ts`/`hazelnut-core.ts` module or the compiled binary) — that is the discriminator, so a
 *  task the emitter has not been taught about still lands in the checked half. */
function taskHops(
  tasks: Readonly<Record<string, string>>,
  cmd: string,
): string[] {
  const hops = [...cmd.matchAll(/(?:^|[\s;&|])deno task ([a-zA-Z0-9:_-]+)/g)]
    .map((m) => tasks[m[1]!])
    .filter((c): c is string => c !== undefined);
  return [cmd, ...hops];
}

function runsProjectCode(cmd: string): boolean {
  // lowercase `hazelnut` covers all three CLI pin shapes — `…/cli/hazelnut.ts`, `jsr:@hazelnut/core/cli`,
  // and a bare binary on PATH. The env prefix `HAZELNUT_DEV=1` is uppercase, so it is not a false exclusion.
  return /(^|\s|&&\s*)deno\s+(run|test)(\s|$)/.test(cmd) &&
    !cmd.includes("hazelnut");
}

function noteUnreadable(
  finding: DoctorFinding,
  unreadable: readonly string[],
): DoctorFinding {
  if (unreadable.length === 0) return finding;
  const shown = unreadable.length <= 4
    ? unreadable.join(", ")
    : `${unreadable.slice(0, 4).join(", ")} (+${unreadable.length - 4} more)`;
  const note = `${shown} could not be read — a pin there would not show`;
  if (finding.status === "ok") {
    return {
      id: finding.id,
      status: "warn",
      detail: `${finding.detail}; ${note}`,
      fix: "make the listed path(s) readable and re-run doctor",
    };
  }
  return { ...finding, detail: `${finding.detail}; ${note}` };
}

/**
 * Every framework version loaded from the app config and scanned project files.
 *
 * A consumer's `deno.json` states the framework version dozens of times: once per import-map entry, and
 * again inside every CLI task line. The pin checks read the import map, so a bump that moves the imports
 * and leaves the task lines behind is invisible to all of them — measured, every gate a consumer runs
 * exits 0 while the tasks invoke an OLDER CLI against the NEWER model. The verdict a consumer
 * reads is then produced by a verifier that is not the one their app is built on, and nothing says so.
 */
function checkVersionCoherent(
  cfg: Readonly<Record<string, unknown>>,
  sources: Readonly<Record<string, string>> = {},
  name = "deno.json",
  unreadable: readonly string[] = [],
): DoctorFinding {
  // RECURSIVE over the whole config, not a list of blocks to read. Reading `imports` and `tasks` by name
  // missed `lint.plugins`, and the finding printed "every framework specifier in this deno.json names X"
  // while it had looked at two places of three — the same shape this check exists to catch. A walk cannot
  // miss a fourth block, and it can say WHERE, which a per-block reader could not.
  const found = new Map<string, Set<string>>();
  const walk = (node: unknown, path: string): void => {
    if (typeof node === "string") {
      // NOT `\d+\.\d+\.\d+`: that truncates `1.0.0-rc.4` to `1.0.0`, so an app pinning `rc.4` against
      // `rc.5` would read as coherent. Take the whole specifier up to a path separator or a delimiter,
      // then drop a leading range operator so `@^0.6.4` and `@0.6.4` are one version.
      for (const m of node.matchAll(FRAMEWORK_VERSION_LITERAL)) {
        const v = normalizeFrameworkPin(m[1]!);
        if (!found.has(v)) found.set(v, new Set());
        found.get(v)!.add(path);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, `${path}[${i}]`));
      return;
    }
    if (node !== null && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        walk(v, path === "" ? k : `${path}.${k}`);
      }
    }
  };
  walk(cfg, "");
  for (const [version, paths] of collectFrameworkVersionLiterals(sources)) {
    if (!found.has(version)) found.set(version, new Set());
    for (const p of paths) found.get(version)!.add(p);
  }
  if (found.size === 0) {
    return noteUnreadable({
      id: "pin/version-coherent",
      status: "ok",
      detail:
        `no published framework version in this ${name} (a path pin names none)`,
    }, unreadable);
  }
  if (found.size === 1) {
    const [only, paths] = [...found.entries()][0]!;
    const where = `${name} and the scanned project files`;
    // The tree agrees with ITSELF; the second half of coherence is whether it agrees with the CLI reading it.
    // Both numbers are in hand right here, and for six releases nothing compared them — a 0.17.0 CLI read a
    // 0.11.0 tree and answered `✓`.
    if (only !== FRAMEWORK_VERSION) {
      const locations = [...paths].map((path) =>
        Object.hasOwn(sources, path) ? path : `${name}:${path}`
      ).sort();
      return noteUnreadable({
        id: "pin/version-coherent",
        status: "warn",
        detail:
          `this tree names ${only} throughout (${where}) but the CLI reading it is ${FRAMEWORK_VERSION} — coherent with itself, not with the half now reading it. Pin locations: ${
            locations.join(", ")
          }`,
        fix:
          `run this app's own \`deno task doctor\` to check its current pin. To move it, update every listed framework pin from ${only} to ${FRAMEWORK_VERSION}, including imports, tasks, lint.plugins, the Dockerfile cache command and CMD. Then re-run`,
      }, unreadable);
    }
    return noteUnreadable({
      id: "pin/version-coherent",
      status: "ok",
      detail:
        `every framework specifier this tree names is ${only}, the version reading it (${where})`,
    }, unreadable);
  }
  // `imports.hazelnut/query` and 37 siblings are one fact; collapse a block to its head so the message
  // names places rather than reciting the map.
  const sourceNames = new Set(Object.keys(sources));
  const head = (p: string) => sourceNames.has(p) ? p : p.split(/[.[]/)[0]!;
  const where = [...found.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([v, paths]) => {
      const blocks = [...new Set([...paths].map(head))].sort();
      const detail = blocks.map((b) => {
        const inB = [...paths].filter((p) => head(p) === b);
        return b === "tasks"
          ? `tasks ${inB.map((p) => p.slice(6)).sort().join(", ")}`
          : b;
      });
      return `${v} (${detail.join(" + ")})`;
    });
  return noteUnreadable({
    id: "pin/version-coherent",
    status: "fail",
    detail: `this tree names ${found.size} framework versions — ${
      where.join("; ")
    }`,
    fix:
      "align the published framework pins at the reported locations, then re-run doctor",
  }, unreadable);
}

/**
 * The app's own third-party pins against the ones this framework resolves (`APP_DEPENDENCY_PINS`).
 *
 * The app's import map is not decoration: a framework file pinned into it resolves hono/zod/drizzle THROUGH
 * that map, so a skew loads two copies in one process — two Hono contexts, two zod registries, and a type
 * error that names two paths in the same cache. `hazelnut new` writes the matching set; an app that bumped
 * only its `hazelnut` pin keeps whatever it was born with, and until now nothing said so.
 *
 * WARN, never fail: a deliberate newer pin is a choice this check reports rather than overrules.
 */
function checkDependencyPins(
  imports: Readonly<Record<string, string>> | undefined,
  name = "deno.json",
  sources: Readonly<Record<string, string>> = {},
): DoctorFinding {
  // Workspace members are independently resolved import maps too. The workspace walker supplies their
  // configs in `sources`; only inspect files that are actually Deno configs, never app TS/JSON data.
  const maps: Array<
    { name: string; imports: Readonly<Record<string, string>> }
  > = [
    { name, imports: imports ?? {} },
  ];
  for (
    const [path, text] of Object.entries(sources).sort(([a], [b]) =>
      a.localeCompare(b)
    )
  ) {
    if (!/(^|[\\/])deno\.jsonc?$/i.test(path)) continue;
    try {
      const cfg = parseDenoConfig(text) as { imports?: Record<string, string> };
      maps.push({ name: path, imports: cfg.imports ?? {} });
    } catch {
      // The workspace config parser owns invalid JSONC diagnostics; this check only compares readable maps.
    }
  }
  // Only keys a member actually carries — a map that never pinned `postgres` is not drifting on it.
  const drifted = maps.flatMap(({ name: configName, imports: app }) =>
    Object.entries(APP_DEPENDENCY_PINS)
      .filter(([k]) =>
        app[k] !== undefined && app[k] !== APP_DEPENDENCY_PINS[k]
      )
      .map(([k, want]) =>
        `${configName}: ${k} ${app[k]} (this build resolves ${want})`
      )
  ).sort();
  if (drifted.length === 0) {
    const shared = maps.reduce(
      (count, { imports: app }) =>
        count +
        Object.keys(APP_DEPENDENCY_PINS).filter((k) => app[k] !== undefined)
          .length,
      0,
    );
    return {
      id: "pin/dependencies",
      status: "ok",
      detail: shared === 0
        ? "this app and its workspace members pin none of the framework's own dependencies"
        : `${shared} shared dependency pin(s) across this app and its workspace members match this build`,
    };
  }
  return {
    id: "pin/dependencies",
    status: "warn",
    detail:
      `dependency pin(s) differ from the ones this framework build resolves — ${
        drifted.join("; ")
      }; a shared package pinned twice loads twice`,
    fix:
      `match them in the named config(s), or re-scaffold and copy the import map across`,
  };
}

/**
 * Container start is the other half of `DEPLOY.md §Least-privilege`. `tasks/least-privilege` only
 * reads `deno.json`; without this check a green doctor still allowed `CMD ["run","-A",…]`.
 * Absent Dockerfile → ok (nothing claims a container start), same posture as a missing `start` task.
 * A present file that did not open is a warn — it is not the absent-file ok.
 *
 * Surface (honest, not a full Dockerfile parser): final stage only (after the last `FROM`);
 * strip `#` comments; last `CMD` and last `USER`; `ENTRYPOINT` also scored for `-A`.
 * A shell wrapper that hides `launch` behind another script name still false-OKs.
 */
function dockerfileFinalStageLines(body: string): string[] {
  const lines = body.split("\n").map((l) => l.replace(/#.*$/, "").trimEnd());
  let lastFrom = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*FROM\b/i.test(lines[i]!)) lastFrom = i;
  }
  return lastFrom < 0 ? lines : lines.slice(lastFrom + 1);
}

function dockerfileLastDirective(
  lines: readonly string[],
  name: "CMD" | "USER" | "ENTRYPOINT",
): string | undefined {
  const re = new RegExp(`^\\s*${name}\\b`, "i");
  let hit: string | undefined;
  for (const l of lines) {
    if (re.test(l)) hit = l;
  }
  return hit;
}

const dockerfileBlanketGrant = /(^|[\s,"\[])(-A|--allow-all)([\s,"\]]|$)/;

function dockerfileUnreadable(unreadable: readonly string[]): boolean {
  return unreadable.some((p) =>
    p === "Dockerfile" || p.endsWith("/Dockerfile")
  );
}

function checkDockerfileLeastPrivilege(
  sources: Readonly<Record<string, string>>,
  unreadable: readonly string[] = [],
): DoctorFinding[] {
  const body = sources["Dockerfile"];
  if (body === undefined) {
    if (dockerfileUnreadable(unreadable)) {
      return [{
        id: "dockerfile/least-privilege",
        status: "warn",
        detail:
          "Dockerfile could not be read — least-privilege was not checked",
        fix: "make Dockerfile readable by the user running doctor, then re-run",
      }];
    }
    return [{
      id: "dockerfile/least-privilege",
      status: "ok",
      detail: "no Dockerfile (nothing claims a container CMD)",
    }];
  }
  const stage = dockerfileFinalStageLines(body);
  const cmd = dockerfileLastDirective(stage, "CMD");
  if (cmd === undefined) {
    return [{
      id: "dockerfile/least-privilege",
      status: "warn",
      detail:
        "Dockerfile has no CMD line in the final stage — DEPLOY expects the container to start via hazelnut launch",
      fix:
        "add a CMD that routes through `hazelnut launch` (see DEPLOY.md §Least-privilege)",
    }];
  }
  const entry = dockerfileLastDirective(stage, "ENTRYPOINT");
  const entryBlanket = entry !== undefined &&
    dockerfileBlanketGrant.test(entry);
  const cmdBlanket = dockerfileBlanketGrant.test(cmd);
  const viaLaunch = /\blaunch\b/.test(cmd);
  if (entryBlanket || cmdBlanket || !viaLaunch) {
    return [{
      id: "dockerfile/least-privilege",
      status: "warn",
      detail: entryBlanket
        ? "Dockerfile ENTRYPOINT grants -A — the container process holds every capability before CMD runs"
        : cmdBlanket
        ? "Dockerfile CMD grants -A — the container process holds every capability, not the set launch would derive"
        : "Dockerfile CMD does not route through hazelnut launch — the container start is not the least-privilege door DEPLOY documents",
      fix:
        "set CMD to `hazelnut launch ./app.ts` (named Deno grants to reach the CLI only — never `-A` on ENTRYPOINT or CMD)",
    }];
  }
  const user = dockerfileLastDirective(stage, "USER");
  if (user === undefined || !/^\s*USER\s+deno\b/i.test(user)) {
    return [{
      id: "dockerfile/least-privilege",
      status: "warn",
      detail:
        "Dockerfile final stage does not end on `USER deno` — the process runs as root (or another user); launch cannot narrow the OS layer",
      fix:
        "add `USER deno` as the last USER in the final stage (denoland/deno creates that user)",
    }];
  }
  return [{
    id: "dockerfile/least-privilege",
    status: "ok",
    detail:
      "Dockerfile final-stage CMD routes through launch without -A, ENTRYPOINT is not -A, and last USER is deno",
  }];
}

function checkDenoJson(
  raw: string | null,
  pinExists: (path: string) => boolean,
  sources: Readonly<Record<string, string>> = {},
  name = "deno.json",
  packageJson?: string | null,
  unreadable: readonly string[] = [],
  workspaceRoot?: DoctorProbes["workspaceRoot"],
  readImportMap?: DoctorProbes["readImportMap"],
): DoctorFinding[] {
  if (raw === null) {
    const configUnreadable = unreadable.find((path) =>
      path === "deno.json" || path === "deno.jsonc"
    );
    if (configUnreadable) {
      return [{
        id: "config/deno-json",
        status: "fail",
        detail:
          `./${configUnreadable} could not be read — the config was not checked`,
        fix: "make the config readable and re-run doctor",
      }];
    }
    return [{
      id: "config/deno-json",
      status: "fail",
      detail: "no ./deno.json or ./deno.jsonc — run doctor from the app root",
      fix: "cd <app> (the dir `hazelnut new` scaffolded)",
    }];
  }
  let cfg: {
    workspace?: unknown;
    tasks?: Record<string, string>;
    nodeModulesDir?: string;
    // Deno's schema: minutes as a number OR a string (minutes / ISO-8601 duration / RFC3339 cutoff / "0"),
    // OR `{ age, exclude }`. `=== 0` saw only the bare number.
    minimumDependencyAge?:
      | number
      | string
      | { age?: number | string; exclude?: readonly string[] };
    imports?: Record<string, string>;
    importMap?: string;
    scopes?: SourceImportMap["scopes"];
    exclude?: readonly string[];
    lint?: {
      plugins?: readonly string[];
      include?: readonly string[];
      exclude?: readonly string[];
      rules?: { exclude?: readonly string[] };
    };
  };
  try {
    cfg = parseDenoConfig(raw) as typeof cfg;
  } catch {
    return [{
      id: "config/deno-json",
      status: "fail",
      detail: `./${name} is not valid JSONC`,
      fix: "fix the syntax error (deno lint names it)",
    }];
  }
  const parentConfig = workspaceRoot === undefined
    ? undefined
    : parseDenoConfig(workspaceRoot.text) as typeof cfg;
  const localMap = readPinImportMap(
    cfg,
    pathToFileURL(resolve(".") + sep).href,
    readImportMap,
  );
  const parentMap = parentConfig && workspaceRoot
    ? readPinImportMap(
      parentConfig,
      pathToFileURL(resolve(dirname(workspaceRoot.path)) + sep).href,
      readImportMap,
    )
    : undefined;
  const imports = { ...parentMap?.imports, ...localMap?.imports };
  const inheritedImports = Object.entries(parentMap?.imports ?? {}).filter(
    ([key]) => !Object.hasOwn(localMap?.imports ?? {}, key),
  );
  let packageScripts: Record<string, string> = {};
  let packageJsonUnreadable = false;
  if (packageJson !== undefined && packageJson !== null) {
    try {
      const pkg = JSON.parse(packageJson) as {
        scripts?: Record<string, unknown>;
      };
      packageScripts = Object.fromEntries(
        Object.entries(pkg.scripts ?? {}).filter((
          entry,
        ): entry is [string, string] => typeof entry[1] === "string"),
      );
    } catch {
      packageJsonUnreadable = true;
    }
  }
  const out: DoctorFinding[] = [];
  // No task that runs THIS PROJECT'S code may hold a blanket grant. `start` is what a deployment runs, and
  // an -A there means the served process holds every capability Deno can give regardless of what the app
  // declares — the exact hole `hazelnut launch` exists to close. The rest of the door set is DERIVED, not
  // named: a `deno run`/`deno test` whose target is project-local runs the author's own code, while every
  // framework-CLI task targets an absolute `file:`/`jsr:`/`https:` entry and is a build tool, not the app.
  // Deno tasks shadow package.json scripts with the same name; package scripts are the fallback set.
  const tasks = { ...packageScripts, ...(cfg.tasks ?? {}) };
  const startCmd = tasks.start;
  const blanketStart = startCmd !== undefined && (
    /(^|\s)(-A|--allow-all)(\s|$)/.test(startCmd) ||
    taskHops(tasks, startCmd).slice(1).some((c) =>
      /(^|\s)(-A|--allow-all)(\s|$)/.test(c) && runsProjectCode(c)
    )
  );
  const blanketAppTasks = Object.entries(tasks)
    .filter(([name, cmd]) =>
      name !== "start" &&
      taskHops(tasks, cmd).some((c) =>
        runsProjectCode(c) && /(^|\s)(-A|--allow-all)(\s|$)/.test(c)
      )
    )
    .map(([name]) => name).sort();
  const blanketTaskNames = [
    ...(blanketStart ? ["start"] : []),
    ...blanketAppTasks,
  ];
  out.push(
    blanketTaskNames.length > 0
      ? {
        id: "tasks/least-privilege",
        status: "warn",
        detail: `task(s) ${
          blanketTaskNames.join(", ")
        } grant -A — the served process and project-code tasks hold every capability Deno can give, including run and ffi`,
        fix: [
          blanketStart
            ? "route `start` through `hazelnut launch ./app.ts` (derives the set; `--explain` shows each grant and what forced it)"
            : undefined,
          blanketAppTasks.length > 0
            ? "name the grants the app needs (`--allow-net --allow-env --allow-read --allow-write=. --unstable-cron`) instead of -A; run `hazelnut launch ./app.ts --explain` to see what the served lane derives"
            : undefined,
        ].filter((item): item is string => item !== undefined).join("; "),
      }
      : packageJsonUnreadable
      ? {
        id: "tasks/least-privilege",
        status: "warn",
        detail:
          "package.json could not be parsed, so its fallback task scripts were not inspected",
        fix:
          "fix package.json syntax so `deno task` and this check can read the same scripts",
      }
      : {
        id: "tasks/least-privilege",
        status: "ok",
        detail: tasks.start === undefined
          ? "no `start` task (nothing claims to be the prod serve command)"
          : "no task that runs this project's code carries a blanket grant",
      },
  );
  out.push(...checkDockerfileLeastPrivilege(sources, unreadable));
  // `launch` derives --unstable-cron itself, so a launcher-routed task needs no literal flag.
  const serveTasks = ["dev", "start"].filter((t) => tasks[t]);
  const missingCron = serveTasks.filter((t) =>
    !tasks[t]!.includes("--unstable-cron") &&
    !tasks[t]!.includes(" launch ")
  );
  out.push(
    missingCron.length > 0
      ? {
        id: "tasks/unstable-cron",
        status: "warn",
        detail: `task(s) ${
          missingCron.join(", ")
        } lack --unstable-cron — in-process scheduler refuses at boot (scheduler/unstable-cron); scheduler:"external" does not use Deno.cron`,
        fix: "add --unstable-cron to the serve task(s)",
      }
      : {
        id: "tasks/unstable-cron",
        status: "ok",
        detail: "serve tasks carry --unstable-cron or route through launch",
      },
  );
  out.push(
    cfg.nodeModulesDir === "auto"
      ? {
        id: "config/node-modules",
        status: "ok",
        detail: 'nodeModulesDir "auto" installs dependencies for drizzle-kit',
      }
      : {
        id: "config/node-modules",
        status: "warn",
        detail:
          'This setting differs from the scaffold, which uses nodeModulesDir "auto" to install the matched drizzle-kit and drizzle-orm packages for migrations',
        fix: `"nodeModulesDir": "auto" in ${name}`,
      },
  );
  out.push(dependencyAgeFinding(cfg.minimumDependencyAge));
  const pin = imports.hazelnut;
  // EVERY framework key, not just the bare one. Layering the surface turned one pin into six — `hazelnut/`
  // plus an exact key per concern subpath, plus the `@hazelnut/core` identity a capability module addresses
  // core by — and a check that reads only `imports["hazelnut"]` reports 7/7 green on an app whose
  // `hazelnut/query` points at a path that was moved. The verb's whole job is to find that before boot does.
  const frameworkPins = Object.entries(imports)
    .filter(([k]) =>
      k === "hazelnut" || k.startsWith("hazelnut/") ||
      k === "@hazelnut/core" || k.startsWith("@hazelnut/core/")
    );
  // EVERY pin that names a path, in every spelling that names one. Probing only `file://` reported
  // "N framework pin(s) resolve" for an app whose relative pin pointed at a directory that is not there —
  // and `pin/portable` below tells apps to use exactly that spelling, so the recommended shape was the
  // unprobed one. A published specifier stays unprobed because it has no path, not because it was skipped.
  const dead = frameworkPins.filter(([key, v]) => {
    const p = localPinPath(v);
    if (p === null) return false;
    const local = Object.hasOwn(localMap?.imports ?? {}, key);
    const map = local ? localMap : parentMap;
    const path =
      !isAbsolute(p) && map && (!local || cfg.importMap !== undefined)
        ? relative(resolve("."), fileURLToPath(new URL(p, map.base)))
        : p;
    return !pinExists(path);
  });
  if (!pin) {
    out.push({
      id: "pin/resolves",
      status: "fail",
      detail: `imports["hazelnut"] missing from ${name}${
        dead.length > 0
          ? `; additionally, ${dead.length} framework pin(s) point at a missing path: ${
            dead.map(([k, v]) => `${k} → ${v}`).join(", ")
          }`
          : ""
      }`,
      fix: dead.length > 0
        ? "restore the framework pin and repoint the missing path(s) with `hazelnut new --local <framework-repo>`"
        : "re-scaffold or restore the framework pin",
    });
  } else if (dead.length > 0) {
    out.push({
      id: "pin/resolves",
      status: "fail",
      detail: `${dead.length} framework pin(s) point at a missing path: ${
        dead.map(([k, v]) => `${k} → ${v}`).join(", ")
      }`,
      fix:
        "repoint with `hazelnut new --local <framework-repo>` or restore the checkout",
    });
  } else {
    // The count says how many were PROBED, never how many exist: a published specifier has nothing on this
    // machine to check, and folding it into "resolve" is the claim the `file://`-only filter used to make.
    const probed = frameworkPins.filter(([, v]) => localPinPath(v) !== null);
    out.push({
      id: "pin/resolves",
      status: "ok",
      detail: probed.length === frameworkPins.length
        ? `${frameworkPins.length} framework pin(s) resolve on this machine (${pin})`
        : `${probed.length} of ${frameworkPins.length} framework pin(s) name a local path and resolve; the rest are published specifiers, resolved at fetch time (${pin})`,
    });
  }
  // `pin/resolves` answers "on THIS machine", and answering it `ok` was the whole report a reader got. A
  // `--local` scaffold pins `file:///Users/<someone>/<checkout>/src/mod-core.ts` — true here, false everywhere
  // else, and outside the `COPY . .` of the Dockerfile the same scaffold emits, so the documented production
  // path does not build from the documented quickstart output while the diagnostic verb reports 7/7 green.
  //
  // The property is PORTABILITY, not the `file://` spelling: a host-absolute path is bound to one filesystem
  // however it is written. A pin that travels with the app directory (`./.hazelnut/modules`, what `--vendor`
  // writes), one relative to it, and a published specifier are all portable and stay `ok`.
  if (pin !== undefined) {
    const isHostAbsolute = (v: string) =>
      v.startsWith("file:/") || (v.startsWith("/") && !v.startsWith("//"));
    // EVERY framework key, mirroring `pin/resolves` above: a concern-subpath pin (`hazelnut/query`) can be
    // repointed at a host-absolute checkout independently of the barrel, and a check reading only the bare
    // key would call that app portable while its Dockerfile's build context cannot reach the path.
    const hostAbsolute = frameworkPins.filter(([, v]) => isHostAbsolute(v));
    out.push(
      hostAbsolute.length > 0
        ? {
          id: "pin/portable",
          status: "warn",
          detail:
            `${hostAbsolute.length} framework pin(s) are host-absolute path(s) (${
              hostAbsolute.map(([k, v]) => `${k} → ${v}`).join(", ")
            }) — they resolve on this machine only, and a container build cannot reach outside its build context`,
          fix:
            "re-scaffold self-contained with `hazelnut new <app> --vendor <framework-repo>` (copies the framework under the app), or repoint the pin(s) at a published specifier",
        }
        : {
          id: "pin/portable",
          status: "ok",
          detail: pin.startsWith(".")
            ? `pin travels with the app dir (${pin})`
            : `published specifier (${pin})`,
        },
    );
  }
  out.push(
    checkProjectCertifiedPins(cfg.workspace, sources, unreadable, [
      { map: localMap, path: name },
      ...parentConfig && workspaceRoot
        ? [{ map: parentMap ?? null, path: workspaceRoot.path }]
        : [],
    ], readImportMap),
  );
  out.push(checkDependencyPins(cfg.imports, name, sources));
  const coherenceSources = workspaceRoot && inheritedImports.length > 0
    ? {
      ...sources,
      [workspaceRoot.path]: JSON.stringify({
        imports: Object.fromEntries(inheritedImports),
      }),
    }
    : sources;
  out.push(
    checkVersionCoherent(
      cfg as Record<string, unknown>,
      coherenceSources,
      name,
      unreadable,
    ),
  );
  // An ambient plugin's rule bodies only ever run inside `deno lint` — no CLI path spawns it — so an app
  // whose `lint.plugins` omits the plugin runs none of them, anywhere, while its `ci` still runs a
  // plugin-less `deno lint` that is green on builtin rules.
  //
  // The message states the CONSEQUENCE, never the rule inventory: this file ships in the core artifact and
  // the inventory belongs to the capability module that owns the rules.
  // Probed in the APP's frame (`pinExists` runs with the app dir as cwd), compared in the sentinel one.
  // BOTH plugins the pin carries (full and/or floor), resolved to disk paths — an app wires ONE, and a source
  // tree carries both, so matching the wired plugin against only the "primary" reported `warn` for a core app
  // that correctly wired the floor beside a pin that also holds the full plugin.
  const pinnedPlugins = [
    ...pinnedPluginSpecifiers(cfg.imports ?? {}, pinExists),
    ...registryLintSpecifiers(cfg.imports ?? {}),
  ].map((s) => resolvePluginSpecifier(s, DOCTOR_ROOT) ?? s);
  const pinnedSpec = pinnedPlugins[0] ?? null;
  // Reported only when this app both runs the build that ships the plugin AND pins a checkout that carries
  // it: telling an app to wire a file its own pin cannot produce is advice it cannot take.
  const rungAvailable = ambientRungAvailable(tasks) &&
    pinnedPlugins.length > 0;
  const plugins = cfg.lint?.plugins ?? [];
  // `lint.exclude` shadows the plugin over whatever it names, and reading only `plugins` reported "ok" for an
  // app whose test files — where a fabricated actor, a raw SQL escape or an `as any` hides — were outside the
  // scan entirely. Whether to exclude is the app's call; making the call INVISIBLE is not.
  // Deno applies the TOP-LEVEL `exclude` to `deno lint` too, so reading only `lint.exclude` reported "ok"
  // for the identical darkening spelled one key up — measured against `deno lint`, not assumed.
  const excluded = [...(cfg.exclude ?? []), ...(cfg.lint?.exclude ?? [])];
  // `lint.include` is the same narrowing inverted: an allowlist scans only what it names.
  const included = cfg.lint?.include ?? [];
  // `lint.rules.exclude` turns a NAMED rule off across the whole repo, and reading only `plugins`+`exclude`
  // reported "ok — static rung wired" for an app that had switched rules off one by one. A path exclude at
  // least narrows to a path; this one is unbounded, so it is the wider hole of the two.
  const mutedRules = (cfg.lint?.rules?.exclude ?? []).filter((r) =>
    r === "hazelnut" || r.startsWith("hazelnut/")
  );
  // IDENTITY against the plugin the app's own pin carries, never a path SHAPE: `./verify/lint-plugin.ts` in
  // the app's own tree satisfies a path-tail test while exporting no rules, and a pin repointed after a
  // checkout move satisfies it while resolving to nothing. Both were reported `ok — static rung wired`.
  const hasHazelnutPlugin = plugins.some((s) => {
    const resolved = resolvePluginSpecifier(s, DOCTOR_ROOT) ?? s;
    return pinnedPlugins.includes(resolved);
  });
  // Every way the config narrows the wired rung, reported TOGETHER: one shadow must not mask the other, and
  // an app that both excludes a path and switches rules off has two gaps, not the first one found.
  const shadows: string[] = [];
  if (mutedRules.length > 0) {
    shadows.push(
      `lint.rules.exclude switches ${
        mutedRules.join(", ")
      } off across the whole app`,
    );
  }
  if (excluded.length > 0) {
    shadows.push(
      `an exclude shadows it over ${
        excluded.join(", ")
      } — the plugin's rules do not run there`,
    );
  }
  if (included.length > 0) {
    shadows.push(
      `lint.include scans only ${
        included.join(", ")
      } — the plugin's rules do not run outside it`,
    );
  }
  if (rungAvailable) {
    out.push(
      hasHazelnutPlugin
        ? shadows.length === 0
          ? {
            id: "lint/static-rung",
            status: "ok" as const,
            detail: `static rung wired (${plugins.length} lint plugin(s))`,
          }
          : {
            id: "lint/static-rung",
            status: "warn" as const,
            detail: `static rung wired, but ${shadows.join("; and ")}`,
            fix:
              "drop the exclude so the whole app is scanned by every rule, or keep it knowingly: what it names is what the static rung does not check",
          }
        : {
          id: "lint/static-rung",
          status: "warn",
          detail:
            `lint.plugins names no entry that resolves to the plugin your pin carries (${pinnedSpec}) — this app's editor-time rule set is not running`,
          fix:
            `add the framework lint plugin to lint.plugins in ${name}, or accept the gap knowingly — \`deno lint\` without it is green on builtin rules only`,
        },
    );
  }
  return out;
}

/** Postgres check: unset URL is the sanctioned dev shape (embedded PGlite); a set URL must reach a
 *  PG >= 16 and SHOULD offer pgvector (vector() columns CREATE EXTENSION it). */
function checkPg(
  url: string | undefined,
  pg: DoctorProbes["pg"],
): DoctorFinding[] {
  if (!url) {
    return [{
      id: "db/postgres",
      status: "ok",
      detail:
        "DATABASE_URL unset — embedded PGlite (dev shape); set it for real-Postgres runs",
    }];
  }
  if (pg === null || "error" in (pg as object)) {
    return [{
      id: "db/postgres",
      status: "fail",
      detail: `DATABASE_URL set but unreachable: ${
        pg && "error" in pg ? pg.error : "no probe"
      }`,
      fix: "check the connection string / that Postgres is up",
    }];
  }
  const v = pg as { serverVersion: string; hasVector: boolean };
  const major = Number(v.serverVersion.split(".")[0]);
  const out: DoctorFinding[] = [];
  out.push(
    major >= 16
      ? {
        id: "db/postgres",
        status: "ok",
        detail: `Postgres ${v.serverVersion} (floor 16)`,
      }
      : {
        id: "db/postgres",
        status: "fail",
        detail: `Postgres ${v.serverVersion} is below the 16 floor`,
        fix: "upgrade the server (the stack pin is PostgreSQL 16+)",
      },
  );
  out.push(
    v.hasVector
      ? { id: "db/pgvector", status: "ok", detail: "pgvector available" }
      : {
        id: "db/pgvector",
        status: "warn",
        detail:
          "pgvector extension unavailable — a vector() field will fail CREATE EXTENSION",
        fix:
          "install pgvector on the server (or use the pgvector/pgvector image)",
      },
  );
  return out;
}

export function runDoctorChecks(
  p: DoctorProbes,
  pinExists: (path: string) => boolean,
): DoctorFinding[] {
  return [
    checkDeno(p.denoVersion),
    ...checkPathShape(
      p.pathEnv,
      Deno.execPath(),
      Deno.build.os,
      p.denoJson,
      p.packageJson,
    ),
    checkLock(p.lockExists, p.lockTracked),
    ...checkDenoJson(
      p.denoJson,
      pinExists,
      p.sources,
      p.denoJsonName,
      p.packageJson,
      p.unreadable ?? [],
      p.workspaceRoot,
      p.readImportMap,
    ),
    ...checkPg(p.databaseUrl, p.pg),
  ];
}

const MARK: Record<DoctorStatus, string> = { ok: "✓", warn: "⚠", fail: "✗" };

/** The id column's width, from the roster — a longer new id widens the column instead of ragging it. */
const ID_WIDTH = Math.max(...DOCTOR_CHECK_IDS.map((id) => id.length)) + 1;

/** Render + exit code: any ✗ → 1 (environment not serviceable), else 0 (warns don't block). */
export function renderDoctor(
  findings: readonly DoctorFinding[],
): { lines: string[]; exit: 0 | 1 } {
  const lines = findings.map((f) =>
    `${MARK[f.status]} ${f.id.padEnd(ID_WIDTH)} ${f.detail}${
      f.fix ? `\n    fix: ${f.fix}` : ""
    }`
  );
  const fails = findings.filter((f) => f.status === "fail").length;
  const warns = findings.filter((f) => f.status === "warn").length;
  lines.push(
    fails > 0
      ? `doctor: ${fails} blocker(s), ${warns} warning(s) — not serviceable`
      : `doctor: environment serviceable (${warns} warning(s))`,
  );
  return { lines, exit: fails > 0 ? 1 : 0 };
}
