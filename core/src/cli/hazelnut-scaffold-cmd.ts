// hazelnut scaffold command group: new, add, steer, explain, migrate --safe-ddl.
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { App } from "../core/app.ts";
import { EXPLAIN_SERVICEABLE_FLAGS } from "../core/contract.ts";
import { recordNativeVendorIntegrity } from "../core/native-vendor.ts";
import { postgresDb } from "../data/db.ts";
import {
  applyRegistration,
  childFailureReason,
  configHasScopeResolver,
  DENO_RUN_GRANT,
  frameworkTreeModule,
  isModuleSpecifier,
  mcpInvokeCommand,
  mcpLaunchCommand,
  nutMcpGateway,
  nutMcpStdio,
  nutModule,
  type NutPlan,
  nutResource,
  pinRefusal,
  registryPackageRootRefusal,
  registryPinFromModuleUrl,
  scaffoldFiles,
  scaffoldInitPlan,
  verifyModuleFlagRefusal,
  wireDeepImports,
  writeNutEmit,
} from "./cli.ts";
import { flagValue } from "./flag-roster.ts";
import { NutCollisionError } from "./scaffold-nut.ts";
import { launchBlockedByPath, namedRunGrantBlockedMessage } from "./doctor.ts";
import {
  loadDoctorSources,
  readDenoConfigReport,
  readDoctorWorkspaceRoot,
} from "../core/app-walk.ts";
import {
  appDirFromArg,
  atomicWrite,
  CliRefusal,
  explainError,
  importAppModule,
  moduleSpec,
  openCliPostgres,
  vendorFrameworkTree,
} from "./hazelnut-io.ts";
import { readCliEnvFile } from "./migrate-verbs-shared.ts";
import {
  classifyMigrateTarget,
  explainOnTarget,
  predictReservedActs,
} from "../authz/trust.ts";
import { selectJudgeCorpus } from "./judge-corpus.ts";

import type { BuildModule } from "./dispatch.ts";
import {
  type ExplainSlot,
  moduleSlot,
  type ProjectSlot,
  type SteerSlot,
} from "./module-slot.ts";

/** The value-taking flags in `new`'s tail — their next token is a value, not a stray name. Both spellings
 * exist (`--pin X` and `--pin=X`); only the separated form consumes a following token.
 */
export const NEW_VALUED_FLAGS: ReadonlySet<string> = new Set([
  "--local",
  "--vendor",
  "--pin",
  "--rules",
  "--steer",
]);

/** The first tail argument that is neither a flag nor a valued flag's value — a second app name the shell
 *  split off. `new` refuses it rather than scaffolding the first word and dropping the rest. */
function strayPositional(rest: readonly string[]): string | undefined {
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith("-")) return a;
    if (NEW_VALUED_FLAGS.has(a)) i++; // skip its value
  }
  return undefined;
}

/** Refuse a relative scaffold target whose existing parent path resolves outside the invocation root.
 *
 * Lexical `..` refusal is insufficient: `apps/api` can still leave the project if `apps` is a symlink.
 * Absolute targets remain explicit user intent; this boundary only holds the documented relative form. */
async function assertRelativeScaffoldParent(modPath: string): Promise<void> {
  if (isAbsolute(modPath)) return;
  const root = await Deno.realPath(Deno.cwd());
  let parent = dirname(resolve(modPath));
  while (true) {
    try {
      const resolved = await Deno.realPath(parent);
      const fromRoot = relative(root, resolved);
      if (
        fromRoot === ".." || fromRoot.startsWith(`..${sep}`) ||
        isAbsolute(fromRoot)
      ) {
        throw new CliRefusal(
          `new: '${modPath}' resolves outside the current directory through an existing link`,
        );
      }
      return;
    } catch (e) {
      if (e instanceof CliRefusal) throw e;
      if (!(e instanceof Deno.errors.NotFound)) throw e;
      const next = dirname(parent);
      if (next === parent) throw e;
      parent = next;
    }
  }
}

export async function dispatchScaffold(
  cmd: string,
  modPath: string,
  rest: string[],
  /** Which build this is — REQUIRED, and stated by the entrypoint. A core build scaffolds a core app on
   *  every pin door; the filesystem probe below only answers "which module set is the tree you POINTED AT". */
  buildModule: BuildModule,
): Promise<void> {
  if (cmd === "mcp") {
    // `hazelnut mcp <stdio|gateway>` — emit the write-once transport entry (12-mcp.md §transport); the
    // collision refuse is writeNutEmit's (emit-then-forget, `add`-style: declares, never overwrites).
    const which = modPath;
    if (which !== "stdio" && which !== "gateway") {
      console.error("usage: hazelnut mcp <stdio|gateway>");
      Deno.exit(2);
    }
    const cliEntry = buildModule === "core" ? "hazelnut-core" : "hazelnut";
    const file = which === "stdio" ? "mcp-stdio.ts" : "gateway.ts";
    let run = mcpLaunchCommand(file);
    const registryPin = registryPinFromModuleUrl(import.meta.url);
    if (registryPin !== null) {
      run = mcpInvokeCommand(file, registryPin, cliEntry, true);
    } else {
      try {
        const root = Deno.realPathSync(
          fileURLToPath(new URL("../..", import.meta.url)),
        );
        run = mcpInvokeCommand(
          file,
          `file://${root.replaceAll("\\", "/")}/src`,
          cliEntry,
          false,
        );
      } catch {
        // compiled binary / embedded VFS — PATH form is the honest fallback
      }
    }
    const plan = which === "stdio" ? nutMcpStdio(run) : nutMcpGateway(run);
    // WIRE FIRST. The emitted entry imports a DEEP path, and a registry pin resolves one only through an
    // EXACT import-map key — leaving that key to the reader made a PATCH ask an app to edit its own
    // deno.json. Wiring AFTER the emit put it behind the overwrite refusal, so the one population the
    // wiring exists for — an app that already ran this verb — could never reach it. The keys are the same
    // whether or not a file gets written, so they are written first and unconditionally.
    const wired = await wireDeepImports(plan.emit);
    for (const k of wired) console.log(`  wired: imports["${k}"]`);
    try {
      await writeNutEmit(plan.emit);
    } catch (e) {
      // An entry that already exists is not a failure: the verb's outcome — a working transport entry
      // with a resolvable import — is what the caller asked for, and it now holds.
      if (e instanceof NutCollisionError) {
        console.log(
          `✓ mcp ${which}: ${file} already present${
            wired.length > 0 ? " — its import key is now wired" : ""
          }`,
        );
        Deno.exit(0);
      }
      console.error(explainError(e));
      Deno.exit(2);
    }
    console.log(
      which === "stdio"
        ? `✓ mcp stdio: ${file} — point your MCP host at \`${run}\` (credentials: HAZELNUT_MCP_TOKEN env)`
        : `✓ mcp gateway: ${file} — run \`APP_URL=<internal-app-url> ${run}\` in the agent-facing network`,
    );
    Deno.exit(0);
  }
  if (cmd === "doctor") {
    if (modPath === "--record-vendor-integrity") {
      try {
        const count = await recordNativeVendorIntegrity(Deno.cwd());
        console.log(
          `Recorded lock-verified metadata for ${count} JSR package(s).`,
        );
      } catch (error) {
        console.error(`doctor: ${explainError(error)}`);
        Deno.exit(1);
      }
      Deno.exit(0);
    }
    // environment checkup (cli/doctor.md): real probes assembled here, checks stay pure/testable.
    const { lockStateFromPorcelain, renderDoctor, runDoctorChecks } =
      await import(
        "./doctor.ts"
      );
    const read = (f: string): string | null => {
      try {
        return Deno.readTextFileSync(f);
      } catch {
        return null;
      }
    };
    const exists = (f: string): boolean => {
      try {
        Deno.lstatSync(f);
        return true;
      } catch {
        return false;
      }
    };
    let lockTracked: import("./doctor.ts").LockState;
    try {
      // `--untracked-files=all --ignored=matching` so the three ways a lock is NOT committed each answer
      // separately: `??` untracked, `!!` gitignored, any other code tracked-but-changed. The old probe
      // (`ls-files --error-unmatch`) read the index entry, which a delete and a rewrite both survive.
      const git = new Deno.Command("git", {
        args: [
          "status",
          "--porcelain",
          "--untracked-files=all",
          "--ignored=matching",
          "--",
          "deno.lock",
        ],
        stdout: "piped",
        stderr: "null",
      }).outputSync();
      lockTracked = lockStateFromPorcelain(
        git.code,
        new TextDecoder().decode(git.stdout),
      );
    } catch (e) {
      // A denied spawn is NOT "no repo": collapsing the two reported every consumer's lock as fine,
      // because the emitted task's own least-privilege grant excludes git.
      lockTracked = e instanceof Deno.errors.NotCapable ? "denied" : "no-git";
    }
    const url = Deno.env.get("DATABASE_URL");
    let pg:
      | { serverVersion: string; hasVector: boolean }
      | { error: string }
      | null = null;
    if (url) {
      try {
        const { default: postgres } = await import("postgres");
        const sql = postgres(url, { max: 1, connect_timeout: 5 });
        try {
          const [{ server_version }] =
            await sql`show server_version` as unknown as [
              { server_version: string },
            ];
          const vec =
            await sql`SELECT 1 FROM pg_available_extensions WHERE name = 'vector'`;
          pg = { serverVersion: server_version, hasVector: vec.length > 0 };
        } finally {
          await sql.end({ timeout: 2 });
        }
      } catch (e) {
        pg = { error: explainError(e) };
      }
    }
    // Deno resolves `deno.json` OR `deno.jsonc`; the probe records WHICH, so a finding's remedy names
    // the file the reader actually opened instead of the spelling it was written against.
    const config = readDenoConfigReport(".");
    const packageJson = read("package.json");
    // Nested configs nobody declared as members: `verify` has read them since 0.15.0, and this verb
    // uses that same reader. A seat that did not open stays on `unreadable` — the checks warn instead
    // of describing a file they never read.
    const loaded = loadDoctorSources(".", config.text);
    const { lines, exit } = renderDoctor(runDoctorChecks({
      denoVersion: Deno.version.deno,
      pathEnv: Deno.env.get("PATH") ?? "",
      denoJson: config.text ?? null,
      workspaceRoot: readDoctorWorkspaceRoot("."),
      readImportMap: read,
      packageJson,
      denoJsonName: config.name ?? "deno.json",
      lockExists: exists("deno.lock"),
      lockTracked,
      databaseUrl: url,
      pg,
      sources: loaded.sources,
      unreadable: [
        ...loaded.unreadable,
        ...(config.unreadable ? [config.unreadable] : []),
      ],
    }, exists));
    for (const l of lines) {
      console.log(l);
    }
    Deno.exit(exit);
  }
  if (cmd === "new") {
    if (!modPath) {
      console.error(
        "usage: hazelnut new <app-name> [--example] [--no-git] [--rules <profile>] [--steer full|index] [--core] [--local <framework-repo-path> | --vendor <framework-repo-path> | --pin <registry-specifier>]",
      );
      Deno.exit(2);
    }
    // `new` is the ONE verb whose positional is a NAME, not a path, so `moduleSpec`'s leading-dash guard never
    // sees it: `hazelnut new --help` created a directory called `--help` and exited 0. A flag in the name slot
    // is a missing argument, and `..` in a name would write the project outside the directory you ran from.
    if (modPath.startsWith("-")) {
      console.error(
        `hazelnut new: '${modPath}' is a flag, not an app name.\n\n` +
          `  The name comes FIRST: \`hazelnut new <app-name> [flags]\`.\n` +
          `  For the verb list, run \`hazelnut help\`.`,
      );
      Deno.exit(2);
    }
    // On Windows the user (and Deno.makeTempDir) hand us `\` separators, so the segment split and the
    // `..` scan must read both; on POSIX `\` stays a plain (charset-refused) character.
    const segs = modPath.split(Deno.build.os === "windows" ? /[\\/]/ : "/");
    if (segs.includes("..")) {
      console.error(
        `hazelnut new: '${modPath}' escapes the current directory.\n\n` +
          `  Pass a name (\`my-app\`) or a path under it (\`apps/api\`), then cd to where you want it.`,
      );
      Deno.exit(2);
    }
    // The name becomes a DIRECTORY and a `cd` in the next-step line this command prints. A space or a shell
    // metacharacter in it makes that printed instruction unpastable, so the charset is checked per segment.
    // A LEADING empty segment is the absolute form (`/tmp/app`), which this verb has always accepted; the
    // drive-absolute form (`C:\apps\api`) is the same exemption. An empty segment anywhere else is a `//`.
    const badSeg = segs
      .filter((seg, i) =>
        !(i === 0 &&
          ((seg === "" && modPath.startsWith("/")) || /^[A-Za-z]:$/.test(seg)))
      )
      .find((seg) =>
        seg === "" || seg === "." || !/^[A-Za-z0-9._-]+$/.test(seg)
      );
    if (badSeg !== undefined) {
      console.error(
        `hazelnut new: '${modPath}' is not a usable app name.\n\n` +
          `  A name segment is letters, digits, '.', '_' and '-' — no spaces, no shell metacharacters.\n` +
          `  The name becomes a directory and a \`cd\` in the next step printed here.\n` +
          `  Try \`my-app\`, or a path under this one like \`apps/api\`.`,
      );
      Deno.exit(2);
    }
    await assertRelativeScaffoldParent(modPath);
    // A second positional is a name the shell split, never a flag: `hazelnut new My App` scaffolded `My/`
    // and dropped `App` on the floor. Silently discarding an argument is worse than refusing it.
    const stray = strayPositional(rest);
    if (stray !== undefined) {
      console.error(
        `hazelnut new: unexpected argument '${stray}' after the app name '${modPath}'.\n\n` +
          `  \`new\` takes exactly ONE name. If the name was meant to contain a space, it cannot —\n` +
          `  join it with '-' instead (\`${modPath}-${stray}\`).`,
      );
      Deno.exit(2);
    }
    // The module is read BEFORE the pin doors: each door's probe is module-aware, because a public core
    // checkout has no `src/mod.ts` and must still be pinnable (scaffold.ts §frameworkTreeModule).
    const wantCore = rest.includes("--core");
    // Whether this run emits a core app, as far as the BUILD and the flags can say — known before any door
    // is probed. A core build never wants a full app, so it must never be refused for asking for one.
    const coreScaffold = buildModule === "core" || wantCore;
    /** Probe one pin door and exit(2) with its own message when the checkout cannot serve this module. */
    const resolvePinRoot = (arg: string, door: string): string => {
      let root: string;
      try {
        root = Deno.realPathSync(arg);
      } catch {
        console.error(
          `hazelnut new ${door}: '${arg}' does not exist — pass the framework REPO ROOT`,
        );
        Deno.exit(2);
      }
      const refusal = pinRefusal(
        frameworkTreeModule((rel) => {
          try {
            Deno.statSync(`${root}/${rel}`);
            return true;
          } catch {
            return false;
          }
        }),
        coreScaffold,
        arg,
        door,
      );
      if (refusal !== null) {
        console.error(refusal);
        Deno.exit(2);
      }
      return root;
    };
    // `--local <path>` pins the framework at an explicit checkout (overriding the auto-derived one).
    // `<path>` is the framework repo root, resolved to a `file://…/src` URL and validated — bad path = loud exit.
    const local = flagValue(rest, "--local");
    if (local.present && "error" in local) {
      console.error(`hazelnut new: ${local.error}`);
      Deno.exit(2);
    }
    let localPin: string | undefined;
    if (local.present && "value" in local) {
      const root = resolvePinRoot(local.value, "--local");
      // `pathToFileURL`, never hand-concatenation: `realPathSync` returns a backslashed path on Windows,
      // and `file://${root}/src` on it is a mixed-separator URL `new URL()` throws on — Deno's resolver
      // happens to tolerate it, so every emitted task line and import carried a malformed pin silently.
      localPin = pathToFileURL(`${root}/src`).href; // e.g. file:///Users/.../hazelnut/src — a Deno-resolvable import base
    }
    // `--vendor <path>` copies the framework `src/` into `.hazelnut/modules/` and pins it relatively —
    // unlike `--local`'s machine-absolute pin, a vendored app is self-contained and portable.
    const vendor = flagValue(rest, "--vendor");
    if (vendor.present && "error" in vendor) {
      console.error(`hazelnut new: ${vendor.error}`);
      Deno.exit(2);
    }
    let vendorRoot: string | undefined;
    if (vendor.present && "value" in vendor) {
      vendorRoot = resolvePinRoot(vendor.value, "--vendor");
      if (localPin) {
        console.error(
          "hazelnut new: --vendor and --local are mutually exclusive (vendor COPIES the src in; local POINTS at it)",
        );
        Deno.exit(2);
      }
    }
    // `--pin <specifier>` — the binary-mode door: `imports.hazelnut` gets the specifier verbatim, CLI
    // tasks call this binary by name, and no ambient lint plugin is emitted (the verify verbs run the
    // same rules). The public core release names the official registry value.
    const pin = flagValue(rest, "--pin");
    if (pin.present && "error" in pin) {
      console.error(`hazelnut new: ${pin.error}`);
      Deno.exit(2);
    }
    let binaryPin = pin.present && "value" in pin ? pin.value : undefined;
    if (binaryPin !== undefined && (localPin || vendorRoot)) {
      console.error(
        "hazelnut new: --pin is mutually exclusive with --local/--vendor (pin NAMES a published specifier; local/vendor point at source)",
      );
      Deno.exit(2);
    }
    if (binaryPin !== undefined) {
      const refusal = registryPackageRootRefusal(binaryPin);
      if (refusal !== null) {
        console.error(`hazelnut new: ${refusal}`);
        Deno.exit(2);
      }
    }
    // No pin flag → derive the checkout the CLI itself runs from (src/cli/ → repo root). There is no
    // remote-git acquisition path — a checkout IS the acquisition path until the registry lands, so
    // `hazelnut new <app>` from one needs no flag at all. A compiled binary has no on-disk src tree —
    // refuse loudly and name the three doors.
    // The DERIVED door differs from the explicit ones on purpose: here the user named no tree, so the module
    // is a property of the install rather than a claim they made. A core-only checkout (the public core
    // artifact) therefore DERIVES a core app and says so — where `--local <core-tree>` without `--core`
    // refuses, because there the user did name a tree and a full app was the claim.
    let derivedCore = false;
    if (!localPin && !vendorRoot && binaryPin === undefined) {
      // The resolution itself must not throw. When this CLI runs from the REGISTRY its own module URL is
      // `https://…`, and `fileURLToPath` rejects a non-file scheme — so an unguarded call crashes with a
      // stack trace on the very first command a published consumer types. Any failure to locate a checkout
      // is the same answer: there is none, say so actionably.
      let root: string | null = null;
      try {
        root = Deno.realPathSync(
          fileURLToPath(new URL("../..", import.meta.url)),
        );
      } catch {
        root = null; // not running from a file:// tree (registry / compiled binary / embedded VFS)
      }
      const treeModule = root === null ? null : frameworkTreeModule((rel) => {
        try {
          Deno.statSync(`${root}/${rel}`);
          return true;
        } catch {
          return false;
        }
      });
      if (treeModule === null) {
        // No tree beside us — but a CLI running FROM THE REGISTRY still knows what it is: derive the pin
        // from its own module URL, the same "pin where I run from" rule the checkout door follows. Without
        // this the published package's first command would demand `--pin <the thing you just ran>`.
        const registryPin = registryPinFromModuleUrl(import.meta.url);
        if (registryPin !== null) {
          binaryPin = registryPin;
          console.log(
            `hazelnut new: pinning ${registryPin} (derived from this CLI's own package).`,
          );
        } else {
          console.error(
            "hazelnut new: no framework checkout found (the CLI is not running from one) — pass --local <framework-repo-path>, --vendor <framework-repo-path>, or --pin <registry-specifier>",
          );
          Deno.exit(2);
        }
      }
      if (treeModule !== null) {
        localPin = pathToFileURL(`${root}/src`).href;
        derivedCore = treeModule === "core";
      }
      if (derivedCore && !wantCore) {
        console.log(
          "hazelnut new: this checkout is the CORE module — scaffolding a core app (no verify envelope).",
        );
      }
    }
    // `--core` emits a core app — pins the `mod-core.ts` barrel + `hazelnut-core.ts` CLI, drops the
    // ambient lint plugin. Orthogonal to --local/--vendor. A CORE build always emits a core app — that
    // is a fact about this binary, not about what is on disk. `--core` and the pointed-at tree's module
    // set can only ADD to it, never override it back to full. A pin that NAMES the core package cannot
    // emit specifiers that package does not contain. The full CLI used to ignore that and born-red the
    // app.
    const pinForcesCore = binaryPin !== undefined &&
      /@hazelnut\/core(?:@|\/|$)/.test(binaryPin);
    const emitCore = coreScaffold || derivedCore || pinForcesCore;
    // A flag this module cannot act on is refused BY NAME rather than accepted and dropped. Every refusal
    // below runs before the target directory exists, so a rejected invocation leaves nothing on disk.
    const moduleRefusal = verifyModuleFlagRefusal(emitCore, rest);
    if (moduleRefusal !== null) {
      console.error(moduleRefusal);
      Deno.exit(2);
    }
    // `--rules` / `--steer` go through `flagValue` (last-wins, both spellings). A `rest.find(startsWith)`
    // reader was first-wins and `=`-only, so `deno task new --rules recommended` (the handbook spelling)
    // was "unexpected argument" and a repeated flag kept the task's value.
    const rulesSlot = flagValue(rest, "--rules");
    if (rulesSlot.present && "error" in rulesSlot) {
      console.error(`hazelnut new: ${rulesSlot.error}`);
      Deno.exit(2);
    }
    const rulesArg = rulesSlot.present ? rulesSlot.value : "recommended";
    // The registry that validates a profile NAME is verify-module, so it must never be a STATIC edge from this
    // core dispatcher: LAZY with a DECLARED shape, inside the branch that can act on the answer. The core
    // core does not arrive here at all — it refused the flag above rather than resolving a profile it cannot run.
    if (!emitCore) {
      const knownProfiles =
        moduleSlot<() => readonly string[]>("cmd.knownProfiles") ??
          (() => [] as readonly string[]);
      if (!knownProfiles().includes(`@hazelnut/${rulesArg}`)) {
        console.error(
          `hazelnut new: unknown --rules profile '${rulesArg}' — known: ${
            knownProfiles().map((n) => n.replace("@hazelnut/", "")).join(", ")
          }`,
        );
        Deno.exit(2);
      }
    }
    // `--steer=full|index` selects the AGENTS.md universal-steer render mode. `full` (default) loads all
    // principles full-body every session; `index` renders one-line stubs, trading always-visible bodies for a fetch.
    const steerSlot = flagValue(rest, "--steer");
    if (steerSlot.present && "error" in steerSlot) {
      console.error(`hazelnut new: ${steerSlot.error}`);
      Deno.exit(2);
    }
    const steerArg = steerSlot.present ? steerSlot.value : "full";
    if (steerArg !== "full" && steerArg !== "index") {
      console.error(
        `hazelnut new: unknown --steer '${steerArg}' — one of: full, index`,
      );
      Deno.exit(2);
    }
    // The two committed projections are FULL-MODULE only, and they are loaded here rather than imported by
    // `scaffoldFiles`: that emitter is synchronous and ships in the core artifact, so its static import of
    // the projectors is what published the principle bodies. A core scaffold never reaches this line, so the
    // roster is not in the core CLI's module graph at all.
    const project = emitCore ? undefined : await (async () => {
      const project = moduleSlot<ProjectSlot>("cmd.project");
      if (!project) return undefined;
      const { cliProjectAgents, projectArchitectureMd } = project;
      // the union (universal + the app's own), never the universal roster alone: the AGENTS.md INDEX tier
      // filters `scope:"project"`, so a universal-only argument can never render a project principle.
      const { principlesForApp } = project;
      // the render mode is stamped onto the app HERE, on the module that owns it — `steer` is not a core
      // config key, so the core-composed seed app cannot carry it in.
      return (app: App, steer?: "index") => ({
        agents: cliProjectAgents(
          { ...app, ...(steer ? { steer } : {}) },
          principlesForApp(app),
        ).content,
        architecture: projectArchitectureMd(app),
      });
    })();
    const files = scaffoldFiles(modPath, {
      example: rest.includes("--example"),
      rules: rulesArg,
      steer: steerArg,
      ...(localPin ? { local: localPin } : {}),
      ...(vendorRoot ? { vendor: true } : {}),
      ...(binaryPin !== undefined ? { binaryPin } : {}),
      ...(emitCore ? { core: true } : {}),
      ...(project ? { project } : {}),
    });
    // `add`-style all-or-nothing preflight: `new` on a directory that already holds an app must refuse
    // BEFORE the first write — the unconditional overwrite plus the first-commit below is tree destruction.
    const exists = async (p: string): Promise<boolean> => {
      try {
        await Deno.lstat(p);
        return true;
      } catch {
        return false;
      }
    };
    const colliding: string[] = [];
    for (const file of Object.keys(files)) {
      if (await exists(`${modPath}/${file}`)) colliding.push(file);
    }
    if (vendorRoot && await exists(`${modPath}/.hazelnut`)) {
      colliding.push(".hazelnut");
    }
    if (colliding.length > 0) {
      // Same sentence as NutCollisionError — the refuse is user-actionable, so it must be
      // CliRefusal (exit 2, no stack). Throwing NutCollisionError leaked through runCli as Uncaught.
      throw new CliRefusal(
        `new: refusing to overwrite existing '${colliding.join(", ")}'`,
      );
    }
    // Stage the complete scaffold beside the target. A vendored copy can fail after several files have landed;
    // keep the target absent until both the scaffold and the overlay are complete, so retrying is safe and the
    // guide's "never left half-scaffolded" promise is true for the first creation path too.
    if (await exists(modPath)) {
      throw new CliRefusal(`new: refusing to overwrite existing '${modPath}'`);
    }
    await Deno.mkdir(dirname(modPath), { recursive: true });
    const staging = await Deno.makeTempDir({
      dir: dirname(modPath),
      prefix: ".hazelnut-new-",
    });
    let staged = true;
    try {
      for (const [file, content] of Object.entries(files)) {
        const path = `${staging}/${file}`;
        await Deno.mkdir(dirname(path), { recursive: true });
        await Deno.writeTextFile(path, content);
      }
      // --vendor copies the shipped framework src (everything except src/tests/, the same set
      // `scripts/build-hash.ts` hashes); bare specifiers resolve via the app's import map, so no deno.json is needed.
      if (vendorRoot) {
        const copied = await vendorFrameworkTree(vendorRoot, staging);
        console.log(
          `  vendored: copied ${copied} framework files into ${modPath}/.hazelnut/modules/ (self-contained, portable)`,
        );
      }
      await Deno.rename(staging, modPath);
      staged = false;
    } catch (e) {
      if (staged) {
        await Deno.remove(staging, { recursive: true }).catch(() => {});
      }
      if (e instanceof CliRefusal) throw e;
      throw new CliRefusal(
        `new: could not create '${modPath}'${
          vendorRoot ? ` while vendoring '${vendorRoot}'` : ""
        } — ` +
          "nothing was left at the target; fix the source or permissions and retry",
      );
    }
    console.log(
      `✓ new: scaffolded '${modPath}/' (${
        Object.keys(files).sort().join(", ")
      })`,
    );
    // cli/new.md §run-steps: `deno cache` → first `migrate generate` → `git init` +
    // initial commit (skipped with --no-git). A failed format is a note; a failed
    // lock or first migration is born-red and exits 1.
    let bornRed = false;
    for (const step of scaffoldInitPlan({ noGit: rest.includes("--no-git") })) {
      try {
        // the plan names `deno` the way the printed note spells it; the SPAWN needs the concrete binary.
        // (backticked so the cli verb scan does not read this comparison as a dispatch point)
        const bin = step.cmd === `deno` ? Deno.execPath() : step.cmd;
        const { code, stderr } = await new Deno.Command(bin, {
          args: [...step.args],
          cwd: modPath,
          stdout: "null",
          stderr: "piped",
        }).output();
        if (code !== 0) {
          const why = childFailureReason(new TextDecoder().decode(stderr));
          if (step.bornGreen) bornRed = true;
          if (step.optional) {
            console.log(
              `  note: ${
                step.failNote ??
                  `\`${step.cmd} ${step.args.join(" ")}\` exited ${code}`
              }`,
            );
            if (why) console.log(`        ${why.slice(0, 200)}`);
            continue;
          }
          console.log(
            `  note: \`${step.cmd} ${
              step.args.join(" ")
            }\` exited ${code} — left untracked; init git yourself`,
          );
          break;
        }
        // `scaffoldFiles()` carries the zero-age override only so a just-published pin can
        // resolve during INIT. Once `deno cache` has written the lock, keeping that override
        // would disable Deno's age floor for the consumer's entire project and make doctor
        // warn on every fresh scaffold. Remove it atomically before migration/git steps.
        if (step.cmd === `deno` && step.args[0] === "cache") {
          try {
            const configPath = `${modPath}/deno.json`;
            const config = JSON.parse(
              await Deno.readTextFile(configPath),
            ) as Record<string, unknown>;
            if (config.minimumDependencyAge === 0) {
              delete config.minimumDependencyAge;
              await atomicWrite(
                configPath,
                `${JSON.stringify(config, null, 2)}\n`,
              );
            }
          } catch (e) {
            bornRed = true;
            console.log(
              `  note: deno.lock warmed, but the temporary dependency-age override could not be removed (${
                explainError(e)
              }); ` +
                `left untracked — remove \`minimumDependencyAge: 0\` from deno.json before adopting this scaffold`,
            );
            break;
          }
        }
      } catch (e) {
        // A DENIED spawn is not a MISSING one, and saying "not found" of a binary the reader can see on
        // their PATH sends them after the wrong wall — with a fix that cannot clear it. The lock-tracked
        // probe above already splits these; this runner is the door that did not.
        const denied = e instanceof Deno.errors.NotCapable;
        const wall = denied && step.cmd === `deno` && launchBlockedByPath()
          ? namedRunGrantBlockedMessage()
          : denied
          ? `\`${step.cmd}\` could not be spawned — the permission sandbox denied it (grant ${
            step.cmd === `deno` ? DENO_RUN_GRANT : `--allow-run=${step.cmd}`
          })`
          : `\`${step.cmd}\` not found`;
        if (step.bornGreen && denied) bornRed = true;
        if (step.optional) {
          console.log(
            `  note: ${denied ? wall : step.failNote ?? `${wall} — skipped`}`,
          );
          continue;
        }
        console.log(
          `  note: ${wall} — skipped git init (run it yourself, or pass --no-git to silence)`,
        );
        break;
      }
    }
    // A checkout pin resolves on THIS machine only, and a container build cannot reach outside its context —
    // so the `Dockerfile` written above cannot build until the pin travels with the app. `doctor` says the
    // same thing (`pin/portable`), but only if you think to run it; the scaffold that emitted the dead
    // artifact is where the reader actually is.
    if (localPin !== undefined) {
      console.log(
        `  note: this app pins the framework at a path on THIS machine, so the Dockerfile it just got cannot build yet.\n` +
          `        Re-scaffold self-contained with \`--vendor <framework-repo>\` (or run \`deno task doctor\`) before you containerise; dev is unaffected.`,
      );
    }
    // A bare PATH-binary pin has no module URL, so `lint.plugins` cannot name the floor and the emitter
    // leaves the app rung-less — which the structural gate then SHIP-BLOCKS (`lint/floor-rung-narrowed`):
    // the floor rules genuinely run nowhere. Said here because the scaffold is where the reader is,
    // and an app that fails its own gate on the first `deno task ci` reads as a broken framework otherwise.
    if (
      binaryPin !== undefined && localPin === undefined &&
      vendorRoot === undefined && !isModuleSpecifier(binaryPin)
    ) {
      console.log(
        `  note: '${binaryPin}' is a PATH binary, which has no module URL — so this app wires no lint plugin, and its ship gate refuses with \`lint/floor-rung-narrowed\`.\n` +
          `        Wire the floor from a resolvable source to clear it: \`"lint": { "plugins": ["jsr:@hazelnut/core@<version>/lint"] }\` in this app's deno.json.`,
      );
    }
    const envHint = "cp .env.example .env";
    console.log(
      `  next: cd ${modPath} && ${envHint}, then \`deno task add module <name>\` and \`deno task add resource <module>/<name>\``,
    );
    Deno.exit(bornRed ? 1 : 0);
  }

  // `hazelnut add module <name>` | `hazelnut add resource <module>/<name> [--features a,b] [--ops x,y]`
  // — declares (not generates): emits an already-registered, ready-to-fill skeleton (cli/add.md).
  if (cmd === "add") {
    // `modPath` is the kind ("module" | "resource"); `rest[0]` is the name/ref; the flags follow.
    const kind = modPath;
    const arg = rest[0];
    if ((kind !== "module" && kind !== "resource") || !arg) {
      console.error(
        "usage: hazelnut add module <name> | hazelnut add resource <module>/<name> [--features a,b] [--ops x,y]",
      );
      Deno.exit(2);
    }
    // Accept both `--features a,b` (space then value, per cli/add.md) and `--features=a,b`.
    // ONE reader. Hand-rolled, this read the FIRST occurrence in both spellings while every other value
    // flag had moved to last-wins — and the source equality that holds that rule matches a flag LITERAL,
    // so a reader passing the flag as a VARIABLE was invisible to it. `flagValue` is the rule; this is a
    // caller of it.
    //
    // The `error` arm returns "" rather than `undefined`, and the difference is load-bearing: `--ops=` is
    // the flag PRESENT with an empty value, and the empty-value refusal below distinguishes it from the
    // flag being absent. Collapsing both to `undefined` made `--ops=` read as "not given" and emit.
    const rawVal = (flag: string): string | undefined => {
      const v = flagValue(rest, flag);
      if (!v.present) return undefined;
      return "value" in v ? v.value : "";
    };
    // An EMPTY value is a mistake, not a choice, and the check has to run over the flags GIVEN rather than
    // the flags a branch happens to read. Reader-side, `add module --ops=` slipped through untouched: the
    // module branch never calls the `--ops` reader, so nothing looked. Validating here covers every flag
    // this verb accepts, on every branch, including one added later that reads neither.
    for (const flag of ["--features", "--ops"]) {
      const raw = rawVal(flag);
      if (raw !== undefined && raw.trim().length === 0) {
        console.error(
          `add: '${flag}' was given an empty value — write ${flag}=<a,b> or drop the flag; an empty ` +
            `value would silently run against the default.`,
        );
        Deno.exit(2);
      }
    }
    // A flag a branch cannot act on is a silent no-op, which reads as "it worked". `add module` takes
    // neither, so naming one is a mistake worth refusing rather than swallowing.
    if (kind === "module") {
      const inert = ["--features", "--ops"].filter((f) =>
        rawVal(f) !== undefined
      );
      if (inert.length > 0) {
        console.error(
          `add: '${inert.join("', '")}' ${
            inert.length > 1 ? "are" : "is"
          } not read by \`add module\` — a module declares no ` +
            `features or ops of its own. Drop ${
              inert.length > 1 ? "them" : "it"
            }, or pass ${
              inert.length > 1 ? "them" : "it"
            } to \`add resource <module>/<name>\`.`,
        );
        Deno.exit(2);
      }
    }
    const flagVal = (flag: string): string[] => {
      const raw = rawVal(flag);
      return raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];
    };
    if (kind === "resource" && flagVal("--features").includes("scope")) {
      let cfg = "";
      try {
        cfg = await Deno.readTextFile("hazelnut.config.ts");
      } catch {
        cfg = "";
      }
      if (!configHasScopeResolver(cfg)) {
        console.error(
          "add: --features scope needs defineConfig({ scope: { key, resolve } }) first — " +
            "a resource with scope:true and no app resolver refuses at boot (scope/resolver-required). " +
            "Write the resolver (see --example), then re-run.",
        );
        Deno.exit(2);
      }
    }
    let plan: NutPlan;
    const realPgLabels = await (async () => {
      const declared = flagVal("--features");
      if (declared.length === 0) return [];
      try {
        const realPg = moduleSlot<{ readonly features: readonly string[] }>(
          "cmd.realPgSet",
        );
        if (!realPg) return [];
        return declared.filter((f) => realPg.features.includes(f)).sort();
      } catch (e) {
        // ONLY the module being absent is expected (a core build ships no `verify/`), and only that degrades
        // to the plain stub. A bare `catch` here made every other failure look identical: a renamed export, a
        // throw inside the module, a typo in the specifier — each silently produced an empty label set and a
        // quietly less accurate stub, with nothing to notice. Re-throw anything that is not the absence.
        const absent = e instanceof TypeError &&
          /Module not found|Cannot find module/i.test(e.message);
        if (!absent) throw e;
        return []; // verify module absent — the plain stub still steers to a live pg in its comment
      }
    })();
    try {
      plan = kind === "module" ? nutModule(arg) : nutResource(arg, {
        features: flagVal("--features"),
        ops: flagVal("--ops"),
        realPgLabels,
      });
    } catch (e) {
      console.error(`add: ${explainError(e)}`);
      Deno.exit(2);
    }
    // Pre-flight: the declaration must have somewhere to be REGISTERED, or it reaches `createApp` from
    // nowhere. An orphan is invisible to every gate — `deno task ci` (lint, check, verify, migrate drift,
    // test) is green over it — so an absent target is a refusal BEFORE any emit, not a warning after one.
    const regFile = plan.registration.file;
    if (!(await Deno.stat(regFile).then(() => true).catch(() => false))) {
      const mod = /modules\/([^/]+)\/\1\.module\.ts$/.exec(regFile)?.[1];
      console.error(
        `add: '${regFile}' does not exist, so this declaration would be registered nowhere and reach ` +
          `\`createApp\` from nothing — every gate would pass over it.\n` +
          (mod !== undefined
            ? `  run \`hazelnut add module ${mod}\` first, then re-run this.`
            : `  create it (or re-run from the app directory) and try again.`),
      );
      Deno.exit(2);
    }
    // The registration binds the declaration's name as an IDENTIFIER in that file, so a different existing
    // binding still collides. `add module config` emitted `import { config }` beside the file's own
    // `export const config`, printed success, exited 0, and left a tree `deno check` refuses (TS2440). A
    // completed add is the exception: when its exact import line is already present, applyRegistration can
    // safely no-op (or finish a missing array entry) and writeNutEmit still verifies every emitted limb. The
    // name to bind is read from the registration itself rather than from the argument.
    const reg = plan.registration;
    let currentRegistration: string;
    let registered: string;
    try {
      currentRegistration = await Deno.readTextFile(reg.file);
      registered = applyRegistration(currentRegistration, reg);
    } catch (e) {
      console.error(` ✗ ${explainError(e)}`);
      Deno.exit(2);
    }
    const binds = plan.registration.inserts
      .map((i) => /^\s*import\s*\{\s*([A-Za-z_$][\w$]*)/.exec(i.insert)?.[1])
      .filter((n): n is string => n !== undefined);
    const bound = await boundIdentifiers(regFile);
    const currentLines = new Set(
      currentRegistration.split("\n").map((l) => l.trim()),
    );
    const plannedImports = reg.inserts
      .filter((i) => i.mode === "line")
      .map((i) => ({
        name: /^\s*import\s*\{\s*([A-Za-z_$][\w$]*)/.exec(i.insert)?.[1],
        line: i.insert.trim(),
      }));
    const clash = binds.find((n) =>
      bound.has(n) &&
      !plannedImports.some((i) => i.name === n && currentLines.has(i.line))
    );
    if (clash !== undefined) {
      console.error(
        `add: '${clash}' is already bound as an identifier in ${regFile}, so registering it there would ` +
          `emit a duplicate declaration and \`deno check\` would refuse the tree.\n` +
          `  choose another name — '${clash}' collides with something that file already declares or imports.`,
      );
      Deno.exit(2);
    }
    // Emits the new files all-or-nothing — a pre-flight collision check refuses the whole set if any target
    // exists with DIFFERENT content (06-generators.md §cross-cutting-rules); a target already carrying this
    // exact content (a resumed re-run after a kill mid-emit) is skipped, not refused. `add` declares, never
    // overwrites a genuinely different file. Each write is temp-then-rename, so a kill mid-write never
    // truncates a limb — only leaves it absent or whole.
    // Registration is computed BEFORE emit: a missing anchor used to write the files and then exit 2, leaving
    // an unregistered declaration every gate would pass over. Dry-run `applyRegistration` first; if the write
    // after emit still fails, roll the emit back.
    const allEmitted = await Promise.all(
      Object.entries(plan.emit).map(async ([file, content]) => {
        try {
          return (await Deno.readTextFile(file)) === content;
        } catch {
          return false;
        }
      }),
    );
    const alreadyComplete = registered === currentRegistration &&
      allEmitted.every(Boolean);
    try {
      await writeNutEmit(plan.emit);
    } catch (e) {
      console.error(explainError(e));
      Deno.exit(2);
    }
    try {
      if (registered !== currentRegistration) {
        await atomicWrite(reg.file, registered);
      }
    } catch (e) {
      for (const file of Object.keys(plan.emit)) {
        await Deno.remove(file).catch(() => {});
      }
      console.error(
        `  ✗ '${reg.file}' became unwritable after the emit — ${
          explainError(e)
        }`,
      );
      Deno.exit(2);
    }
    console.log(
      alreadyComplete
        ? `✓ add: '${modPath}' is already complete — no changes`
        : `✓ add: emitted ${Object.keys(plan.emit).length} file(s) — ${
          Object.keys(plan.emit).join(", ")
        }`,
    );
    console.log(`  registered in ${reg.file}`);
    console.log(
      "  off-wire: no HTTP route or MCP tool is exposed until you declare the `http:` and/or `mcp:` face",
    );
    // The next step DEPENDS ON THE BUILD. `verify` re-projects AGENTS.md, but a core build serves no such
    // verb and its scaffold emits no such file, so naming it there sends the reader to `Task not found`.
    console.log(
      buildModule === "core"
        ? `  next: deno task migrate generate, then deno task ci — commit the migration with the new declaration`
        : `  next: deno task migrate generate, then deno task verify and deno task ci — commit the migration and refreshed AGENTS.md`,
    );
    Deno.exit(0);
  }

  // `hazelnut steer [<id>] [--json] [--for <feature>] [--layer <layer>]` — L0-projected steer (read-mode, no
  // app, no write; 06-generators.md §projector). All forms exit 0; an unknown id is a loud not-found (exit 2).
  if (cmd === "steer") {
    // LAZY on purpose, all of it: `steer` is verify-module and `hazelnut-core.ts` refuses the verb before
    // dispatch, so nothing here belongs in the core artifact. Statically imported, these three modules put
    // the 20 authored principle bodies AND the 421-line AGENTS.md projector in a public core package.
    // The DECLARED roster shape: this dispatcher FORWARDS the value and reads `id` for the not-found
    // hint, nothing more — so it names that much and never the module's own record type.
    type Ps = ReadonlyArray<{ readonly id: string }>;
    const universalPrinciples = moduleSlot<Ps>("cmd.universalPrinciples") ??
      ([] as unknown as Ps);
    // By KEY, for the reason the whole slot registry exists: this branch is unreachable on a core build,
    // but the SPECIFIER is what the analyser reads, so naming the module here put the twenty authored
    // principle bodies and the AGENTS.md projector in the core artifact's graph (`module-slot.ts`).
    const steer = moduleSlot<SteerSlot>("cmd.steer");
    if (!steer) {
      console.error("steer: this build does not serve it");
      Deno.exit(2);
    }
    const {
      projectAgentsMd,
      projectSteer,
      projectSteerJson,
      projectSteerResourceSlice,
      projectSteerSlice,
    } = steer;
    const featuresOfResource =
      moduleSlot<ProjectSlot>("cmd.project")?.featuresOfResource ??
        (() => [] as string[]);
    const flags = [modPath, ...rest].filter((a): a is string =>
      a !== undefined
    );
    const flagAfter = (flag: string): string | undefined => {
      const v = flagValue(flags, flag);
      return v.present && "value" in v ? v.value : undefined;
    };
    // `hazelnut steer --reserved` (14-trust-gradient.md §off-machine-gate) — pure prediction of which acts
    // the gradient will gate and how each routes; target keys on `--env` exactly like migrate.
    if (flags.includes("--reserved")) {
      const envName = flagAfter("--env");
      const fileEnv = await readCliEnvFile(
        envName !== undefined ? `.env.${envName}` : ".env",
        "steer --reserved",
      );
      const target = classifyMigrateTarget({
        envName,
        fileSuppliedUrl: fileEnv?.DATABASE_URL !== undefined,
      });
      const acts = predictReservedActs(target, {
        hasSecondPrincipalGate: false,
      });
      if (flags.includes("--json")) {
        console.log(JSON.stringify(acts, null, 2));
        Deno.exit(0);
      }
      const label = envName ??
        (target === "prod" ? "an ambient/unset DATABASE_URL" : "default .env");
      console.log(`# reserved acts — target ${target} (${label})`);
      for (const a of acts) {
        console.log(`- ${a.act}`);
        console.log(
          `    consequence: ${a.consequence} · routing: ${a.routing} · home: ${a.home}`,
        );
      }
      Deno.exit(0);
    }
    // `--json` — the machine projection (no id, no slice): the full {id,title,body,appliesTo,verifierTag}[].
    if (flags.includes("--json")) {
      console.log(projectSteerJson(universalPrinciples));
      Deno.exit(0);
    }
    // `--for <feature>` / `--layer <layer>` — the scoped steer slice (at least one filter present).
    const feature = flagAfter("--for");
    const layerRaw = flagAfter("--layer");
    if (feature !== undefined || layerRaw !== undefined) {
      const LAYERS = ["logic", "declaration", "queries"] as const;
      if (
        layerRaw !== undefined &&
        !LAYERS.includes(layerRaw as typeof LAYERS[number])
      ) {
        console.error(
          `✗ steer: '--layer ${layerRaw}' is not a layer — one of: ${
            LAYERS.join(", ")
          }`,
        );
        Deno.exit(2);
      }
      const layer = layerRaw as typeof LAYERS[number] | undefined;
      // `--for <resource> <app>` (06-generators.md §projector) — the model-driven resource slice: the app-path
      // positional disambiguates it from the appless `--for <X>` feature slice.
      const consumed = new Set<number>();
      flags.forEach((f, i) => {
        if (f === "--for" || f === "--layer") {
          consumed.add(i);
          consumed.add(i + 1);
        }
      });
      const appArg = flags.find((f, i) =>
        !consumed.has(i) && !f.startsWith("--")
      );
      if (feature !== undefined && appArg !== undefined) {
        const spec = moduleSpec(appArg);
        const mod = await importAppModule(spec) as { app?: App; default?: App };
        const loaded = mod.app ?? mod.default;
        if (!loaded) {
          console.error(`✗ steer: module '${appArg}' does not export 'app'`);
          Deno.exit(2);
        }
        const m = loaded.model.find((x) => x.name === feature);
        if (!m) {
          console.error(
            `✗ steer: '${feature}' is not a resource in '${appArg}' — one of: ${
              loaded.model.map((x) => x.name).sort().join(", ")
            }`,
          );
          Deno.exit(2);
        }
        const explain = moduleSlot<ExplainSlot>("cmd.explain");
        const project = moduleSlot<ProjectSlot>("cmd.project");
        if (!explain || !project) {
          console.error(
            "steer: this build cannot discover the complete app rule roster",
          );
          Deno.exit(2);
        }
        const prepared = await explain.prepareAppForExplain(
          loaded,
          appDirFromArg(appArg),
        );
        if (prepared.errors.length > 0) {
          console.error(
            `✗ steer: cannot project the complete roster; source discovery could not read: ${
              prepared.errors.map((e: { path: string; error: string }) =>
                `${e.path} (${e.error})`
              ).join("; ")
            }`,
          );
          Deno.exit(2);
        }
        console.log(
          projectSteerResourceSlice(
            project.principlesForApp(prepared.app),
            {
              resource: feature,
              features: featuresOfResource(m),
              layer,
            },
          ),
        );
        Deno.exit(0);
      }
      console.log(projectSteerSlice(universalPrinciples, { feature, layer }));
      Deno.exit(0);
    }
    const id = modPath; // the optional principle id (the first positional after `steer`)
    if (id === undefined) {
      console.log(projectAgentsMd(universalPrinciples));
      Deno.exit(0);
    }
    const body = projectSteer(universalPrinciples, id);
    if (body === null) {
      const ids = universalPrinciples.map((p) => p.id).sort();
      console.error(
        `✗ steer: '${id}' is not a known principle — one of: ${ids.join(", ")}`,
      );
      Deno.exit(2);
    }
    console.log(body);
    Deno.exit(0);
  }

  // `hazelnut explain` modes (09-verifier.md §hazelnut-explain): read-mode only. `--residual`/`--obligations` re-derive
  // the model (they take the app path); every mode exits 0 (rendered) / 2 (un-composable/not-found), never 1.
  if (cmd === "explain") {
    // explain is a verify-module verb. Loading its bodies inside the branch was never enough: the analyser
    // reads the SPECIFIER, not the branch, so five withheld files entered the core artifact's graph and a
    // core consumer's first run fetched them (`module-slot.ts`). By KEY, the core graph never names them.
    const explain = moduleSlot<ExplainSlot>("cmd.explain");
    if (!explain) {
      console.error("explain: this build does not serve it");
      Deno.exit(2);
    }
    const {
      cliExplain,
      cliExplainFeature,
      cliExplainObligations,
      cliExplainResidualStubs,
      prepareAppForExplain,
      scanEscalatedMarkers,
      scanWaiverMarkers,
      cliExplainAs,
      cliExplainAsRow,
      cliExplainResidual,
      cliExplainDiagram,
      cliConsumers,
      featureCatalog,
    } = explain;
    const json = rest.includes("--json");
    const loadApp = async (appArg: string): Promise<App> => {
      const spec = moduleSpec(appArg);
      const mod = await importAppModule(spec) as { app?: App; default?: App };
      const a = mod.app ?? mod.default;
      if (!a) {
        console.error(`module '${appArg}' does not export 'app'`);
        Deno.exit(2);
      }
      return a;
    };
    const loadPreparedApp = async (appArg: string) => {
      const dir = appDirFromArg(appArg);
      const prepared = await prepareAppForExplain(await loadApp(appArg), dir);
      if (prepared.errors.length > 0) {
        console.error(
          `✗ explain: cannot project the complete roster; source discovery could not read: ${
            prepared.errors.map((e: { path: string; error: string }) =>
              `${e.path} (${e.error})`
            ).join("; ")
          }`,
        );
        Deno.exit(2);
      }
      return { ...prepared, dir };
    };
    const loadAppWithRoster = async (appArg: string): Promise<App> =>
      (await loadPreparedApp(appArg)).app as App;
    // Rejects any `--flag` the dispatcher cannot service before the positional fall-through, so an
    // advertised-but-unwired flag is never silently swallowed (`--semantics` is the positional mode instead).
    const EXPLAIN_MODIFIER_FLAGS = [
      "--json",
      "--anon",
      "--claim",
      "--row",
      "--scope",
      "--env",
    ]; // --row/--scope/--env modify the --as mode (per-row attribution + prod-target collapse) — not standalone modes
    /** The flags that CONSUME the next token. Declared once, because every positional slot in this verb has
     *  to subtract them: a value and an app path are the same shape, so a slot found by "first non-flag" is
     *  found wrong the moment a value-taking modifier precedes it. */
    const EXPLAIN_VALUE_FLAGS = new Set<string>([
      "--as",
      "--claim",
      "--row",
      "--scope",
      "--env",
    ]);
    const explainAllowed = new Set<string>([
      ...EXPLAIN_SERVICEABLE_FLAGS,
      ...EXPLAIN_MODIFIER_FLAGS,
    ]);
    const unknownFlag = [modPath, ...rest].find((a) =>
      a !== undefined && a.startsWith("--") && !explainAllowed.has(a)
    );
    if (unknownFlag) {
      console.error(
        `✗ explain: unknown flag '${unknownFlag}' — serviceable: ${
          EXPLAIN_SERVICEABLE_FLAGS.join(", ")
        } (note: semantics is a positional mode, \`hazelnut explain semantics <id|feature>\`, not a flag)`,
      );
      Deno.exit(2);
    }
    if (modPath === "--residual") {
      // Scans the app's source tree for the `// hazelnut-*` waived-red marker family and the
      // `// hazelnut-escalated` standing items, so committed waivers and third-exit escalates surface live.
      const appArg = rest.find((a) => !a.startsWith("--"));
      if (!appArg) {
        console.error("usage: hazelnut explain --residual <app> [--json]");
        Deno.exit(2);
      }
      const prepared = await loadPreparedApp(appArg);
      const dir = prepared.dir;
      const tree = prepared.sources;
      const escalated = scanEscalatedMarkers(tree);
      const waivers = scanWaiverMarkers(tree); // the `// hazelnut-*` waived-red family incl. test-waived/trivial-op
      const corpus = await selectJudgeCorpus(dir, "full", {
        readTree: () => Promise.resolve(tree),
      });
      // the residual reaches the configured judge (app.verify.judge via runVerifyJudged) — async.
      const r = await cliExplainResidual(prepared.app, {
        json,
        escalated,
        waivers,
        code: corpus.code,
        workingDirectory: dir,
      });
      console.log(r.stdout);
      Deno.exit(r.code);
    }
    if (modPath === "--obligations") {
      // `rest[0]` is the <resource>, `rest[1]` is the <app> path (skipping flags).
      const positional = rest.filter((a) => !a.startsWith("--"));
      const [resource, appArg] = positional;
      if (!resource || !appArg) {
        console.error(
          "usage: hazelnut explain --obligations <resource> <app> [--json]",
        );
        Deno.exit(2);
      }
      const r = cliExplainObligations(
        await loadAppWithRoster(appArg),
        resource,
        {
          json,
        },
      );
      console.log(r.stdout);
      Deno.exit(r.code);
    }
    if (modPath === "--diagram") {
      // `hazelnut explain --diagram <app>` — projects the composed model as deterministic mermaid (module
      // subgraphs + parent/reference + emits→subscriber edges). No --json — stdout mermaid is the artifact.
      const appArg = rest.find((a) => !a.startsWith("--"));
      if (!appArg) {
        console.error("usage: hazelnut explain --diagram <app>");
        Deno.exit(2);
      }
      const r = cliExplainDiagram(await loadApp(appArg));
      console.log(r.stdout);
      Deno.exit(r.code);
    }
    if (modPath === "--stubs") {
      // `hazelnut explain --stubs <resource> <app>` — the born-RED per-residual test stubs (finer grain of
      // --obligations). Same positional shape; no --json — the output is paste-ready test source.
      const positional = rest.filter((a) => !a.startsWith("--"));
      const [resource, appArg] = positional;
      if (!resource || !appArg) {
        console.error("usage: hazelnut explain --stubs <resource> <app>");
        Deno.exit(2);
      }
      const r = cliExplainResidualStubs(
        await loadAppWithRoster(appArg),
        resource,
      );
      console.log(r.stdout);
      Deno.exit(r.code);
    }
    // `hazelnut explain <module.resource>[#member] --consumers <app> [--json]` — re-derives the boot import graph
    // and lists the cross-module consumers an edit here would reach.
    if (modPath && rest.includes("--consumers")) {
      const hashAt = modPath.indexOf("#");
      const refPart = hashAt === -1 ? modPath : modPath.slice(0, hashAt);
      const member = hashAt === -1 ? undefined : modPath.slice(hashAt + 1);
      const dot = refPart.lastIndexOf(".");
      const producerResource = dot === -1 ? refPart : refPart.slice(dot + 1);
      const appArg = rest.find((a) => !a.startsWith("--"));
      if (!appArg) {
        console.error(
          "usage: hazelnut explain <module.resource>[#member] --consumers <app> [--json]",
        );
        Deno.exit(2);
      }
      const r = cliConsumers(await loadApp(appArg), producerResource, {
        member,
        json,
      });
      console.log(r.stdout);
      Deno.exit(r.code);
    }
    // `hazelnut explain <resource> --as <archetype> <app> [--claim k]… [--anon] [--json]` (13-authz.md §explain)
    // — the read-stack explanation. `--claim k` seeds typed perms; `--anon` makes the rowPolicy see `null`.
    const asAt = rest.lastIndexOf("--as");
    if (modPath && asAt !== -1) {
      const archetypeName = rest[asAt + 1];
      if (archetypeName === undefined || archetypeName.startsWith("--")) {
        console.error(
          "usage: hazelnut explain <resource> --as <archetype> <app> [--claim k]… [--anon] [--json]",
        );
        Deno.exit(2);
      }
      // The app path is a POSITIONAL, and a value-taking flag's value has the same shape, so the slot has to
      // be found by excluding every consumed token — not just the archetype after `--as`. Excluding that one
      // alone, `--claim license:issue ./app.ts` resolved the app to `license:issue` and the dynamic import
      // threw an UNCAUGHT TypeError (exit 1, stack trace) where every other form error here is a named exit 2.
      // Both orders now resolve; a genuinely absent app still falls to the usage banner below.
      const consumed = new Set<number>();
      rest.forEach((a, i) => {
        const next = rest[i + 1];
        if (
          EXPLAIN_VALUE_FLAGS.has(a) && next !== undefined &&
          !next.startsWith("--")
        ) {
          consumed.add(i + 1);
        }
      });
      const appArg = rest.find((a, i) =>
        !a.startsWith("--") && !consumed.has(i)
      );
      if (!appArg) {
        console.error(
          "usage: hazelnut explain <resource> --as <archetype> <app> [--claim k]… [--anon] [--json]",
        );
        Deno.exit(2);
      }
      const claims = rest.flatMap((
        a,
        i,
      ) => (a === "--claim" && rest[i + 1] && !rest[i + 1]!.startsWith("--")
        ? [rest[i + 1]!]
        : [])
      );
      const archetype = {
        name: archetypeName,
        claims,
        anonymous: rest.includes("--anon"),
      };
      // `--row <id>` evaluates the stack conjunct-by-conjunct for one id against the live database —
      // SELECT-1 probes only, never row content. `--scope <value>` tests the partition conjunct.
      const rowAt = rest.lastIndexOf("--row");
      if (rowAt !== -1) {
        const rowId = rest[rowAt + 1];
        if (rowId === undefined || rowId.startsWith("--")) {
          console.error(
            "usage: hazelnut explain <resource> --as <archetype> --row <id> <app> [--env <name>] [--scope v] [--json]",
          );
          Deno.exit(2);
        }
        // Target classification mirrors the migrate env-guard: only a default-`.env`-supplied URL is dev.
        // On a prod target `explainOnTarget` collapses output to a bare `forbidden` — else an id-enumeration oracle.
        const envAt = rest.lastIndexOf("--env");
        const envName =
          envAt !== -1 && rest[envAt + 1] && !rest[envAt + 1]!.startsWith("--")
            ? rest[envAt + 1]
            : undefined;
        const envFile = envName !== undefined ? `.env.${envName}` : ".env";
        const fileEnv = await readCliEnvFile(envFile, "explain --row");
        if (fileEnv === undefined && envName !== undefined) {
          throw new CliRefusal(
            `explain --row: --env ${envName} names ${envFile}, but that file is not present`,
          );
        }
        const url = fileEnv?.DATABASE_URL ?? Deno.env.get("DATABASE_URL");
        if (!url) {
          console.error(
            "explain --row: DATABASE_URL is not set (the per-row probe reads the live database)",
          );
          Deno.exit(2);
        }
        const target = classifyMigrateTarget({
          envName,
          fileSuppliedUrl: fileEnv?.DATABASE_URL !== undefined,
        });
        const scopeAt = rest.lastIndexOf("--scope");
        const scope = scopeAt !== -1 && rest[scopeAt + 1] &&
            !rest[scopeAt + 1]!.startsWith("--")
          ? rest[scopeAt + 1]
          : undefined;
        // app path: the first non-flag token that isn't the archetype name, row id, scope value, or env name.
        const appArg2 = rest.find((a, i) =>
          !a.startsWith("--") && i !== asAt + 1 && i !== rowAt + 1 &&
          (scopeAt === -1 || i !== scopeAt + 1) &&
          (envAt === -1 || i !== envAt + 1)
        );
        if (!appArg2) {
          console.error(
            "usage: hazelnut explain <resource> --as <archetype> --row <id> <app> [--env <name>] [--scope v] [--json]",
          );
          Deno.exit(2);
        }
        const sql = await openCliPostgres(url, "explain --row", (message) => {
          throw new CliRefusal(explainOnTarget(target, message));
        });
        try {
          const r = await cliExplainAsRow(
            await loadApp(appArg2),
            modPath,
            archetype,
            rowId,
            postgresDb(sql),
            { scope, json },
          );
          console.log(explainOnTarget(target, r.stdout));
          Deno.exit(r.code);
        } finally {
          await sql.end();
        }
      }
      const r = cliExplainAs(await loadApp(appArg), modPath, archetype, {
        json,
      });
      console.log(r.stdout);
      Deno.exit(r.code);
    }
    if (!modPath) {
      console.error(
        "usage: hazelnut explain <invariant-id> | <feature> | --residual <app> | --obligations <resource> <app> | <resource> --as <archetype> <app>",
      );
      Deno.exit(2);
    }
    // `hazelnut explain <feature>` (04-features.md) — a positional naming a known feature renders its card;
    // `explain semantics <id|feature>` is the explicit form for a name colliding with an invariant id.
    if (modPath === "semantics") {
      const target = rest.find((a) => !a.startsWith("--"));
      if (!target) {
        console.error("usage: hazelnut explain semantics <id|feature>");
        Deno.exit(2);
      }
      // an id first (the existing semantics mode), else a feature card (the loud not-found rides cliExplainFeature)
      const fromId = cliExplain(target);
      const r = fromId.code === 0 ? fromId : cliExplainFeature(target);
      console.log(r.stdout);
      Deno.exit(r.code);
    }
    if (featureCatalog[modPath]) {
      const r = cliExplainFeature(modPath);
      console.log(r.stdout);
      Deno.exit(r.code);
    }
    // A known id renders its block + exits 0; an unknown id is a loud not-found + non-zero (cli §explain).
    const r = cliExplain(modPath);
    console.log(r.stdout);
    Deno.exit(r.code);
  }

  // `hazelnut migrate --safe-ddl [<sql-file> | -]` (cli/migrate.md §safe-ddl) — runs the file-pure migrate
  // sub-roster over a migration SQL string, exiting non-zero on a build-error-level finding. No app, no DB.
}

/** Every identifier the registration target already BINDS — every spelling of an import binding and its
 *  top-level declarations. A new declaration registered under a bound name is a duplicate the typecheck
 *  refuses, not a wiring. */
async function boundIdentifiers(file: string): Promise<Set<string>> {
  const out = new Set<string>();
  let src: string;
  try {
    src = await Deno.readTextFile(file);
  } catch {
    return out; // unreadable is answered by the existence check above
  }
  // Braced bindings: `import { x }`, `import type { x }`, the inline `{ type x }` modifier, and the
  // mixed `import d, { x }`. The part reader strips the inline modifier before the alias split —
  // `{ type x as y }` binds `y`, and the unstripped reader recorded the string "type x".
  for (
    const m of src.matchAll(
      /^\s*import\s+(?:type\s+)?(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]*)\}/gm,
    )
  ) {
    for (const part of m[1]!.split(",")) {
      const name = part.trim().replace(/^type\s+(?=[A-Za-z_$])/, "").split(
        /\s+as\s+/,
      ).pop()?.trim();
      if (name) out.add(name);
    }
  }
  for (
    const m of src.matchAll(
      /^\s*import\s+(?:type\s+)?\*\s*as\s+([A-Za-z_$][\w$]*)/gm,
    )
  ) {
    out.add(m[1]!);
  }
  for (
    const m of src.matchAll(
      /^\s*import\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s*(?:,|\s+from\b)/gm,
    )
  ) {
    out.add(m[1]!);
  }
  for (
    const m of src.matchAll(
      /^\s*(?:export\s+)?(?:const|let|var|function|class|enum|type|interface)\s+([A-Za-z_$][\w$]*)/gm,
    )
  ) {
    out.add(m[1]!);
  }
  return out;
}
