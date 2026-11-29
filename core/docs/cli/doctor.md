# `hazelnut doctor`

> **Reference** — for anyone whose app will not start, migrate, or serve. Checks
> the machine and the project's plumbing, and tells you the fix.

Run it as `deno task doctor` inside a scaffolded app, or `hazelnut doctor` from
an app root. It checks the **environment**: the Deno line, the lock file, the
project config, the framework pin, and the database. Whether your app's own code
is correct is a different question and not this verb's job.

## Recovering a missing lockfile

If the dependency inputs are unchanged and the lockfile is in the current
commit, restore it with `git restore --source=HEAD -- deno.lock` before running
doctor. Deno resolves the CLI before doctor starts and can write a new lockfile
or stop at dependency resolution.

To rebuild the lockfile, run the app's normal CI tasks with a writable lockfile
so Deno records the dependencies of the app, CLI and tests. Review and commit
`deno.lock`, then repeat the checks with the lockfile frozen.

## Record integrity for Deno-vendored dependencies

After Deno populates `vendor/` for an app with `"vendor": true`, run
`deno task doctor --record-vendor-integrity` from the app or workspace root
while you have access to JSR. It saves the raw metadata for the versions in
`deno.lock` under `vendor/.hazelnut-integrity/`. Commit that directory alongside
the vendor files and lockfile for repeatable offline checks. Run the command
again after updating the lockfile.

Verify uses that evidence offline. Files with matching bytes stay outside the
app-source checks. Locally changed files and files whose provenance could not be
established stay in scope and receive a file-specific advisory. Direct URL
dependencies can use the URL hashes already in `deno.lock`.

## Checks

| Check                        | ok                                                                                                                                                            | warn                                                                                                                                                   | fail                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deno/version`               | the tested Deno line                                                                                                                                          | another 2.x line — runs, but unverified                                                                                                                | 1.x, below the boot floor                                                                                                                                         |
| `env/path-shape`             | the running deno's directory is on PATH, or tasks use a bare `--allow-run`                                                                                    | named `--allow-run=deno` and PATH dropped the deno directory (MSYS) — those tasks refuse their child spawn                                             | —                                                                                                                                                                 |
| `supply-chain/lock`          | `deno.lock` present, committed, and unchanged since                                                                                                           | missing; untracked; gitignored; changed since the commit; git spawn denied; or this tree is not a git repo                                             | —                                                                                                                                                                 |
| `config/deno-json`           | —                                                                                                                                                             | —                                                                                                                                                      | absent (wrong directory), or not valid JSONC                                                                                                                      |
| `tasks/least-privilege`      | no effective task from `deno.json` or `package.json` that runs your code carries a blanket grant                                                              | `start`, or a `deno run`/`deno test` that runs this project's own code (not a hazelnut CLI task), grants `-A`                                          | —                                                                                                                                                                 |
| `dockerfile/least-privilege` | no Dockerfile, or the **final stage**'s last `CMD` routes through `hazelnut launch` without `-A`, its `ENTRYPOINT` is not `-A`, and its last `USER` is `deno` | final-stage last `CMD` grants `-A`, skips `launch`, is missing, `ENTRYPOINT` grants `-A`, last `USER` is not `deno`, or `Dockerfile` could not be read | —                                                                                                                                                                 |
| `tasks/unstable-cron`        | the serve tasks carry the flag, or route through launch                                                                                                       | a serve task lacks it — in-process scheduler refuses at boot; `scheduler: "external"` does not use Deno.cron                                           | —                                                                                                                                                                 |
| `config/node-modules`        | `nodeModulesDir` is `"auto"`                                                                                                                                  | other values differ from the scaffold setting. Run the migration command to check the installed packages                                               | —                                                                                                                                                                 |
| `config/dependency-age`      | the window is in force — unset, a non-zero duration, or a past RFC3339 cutoff                                                                                 | it resolves to `0`; it is unparseable; or it is a future RFC3339 cutoff (window off until that date)                                                   | —                                                                                                                                                                 |
| `pin/resolves`               | every framework pin that names a path is on disk                                                                                                              | —                                                                                                                                                      | `imports["hazelnut"]` is missing, or a pin naming a path points at nothing                                                                                        |
| `pin/portable`               | the pin travels with the app, or names a published module                                                                                                     | the pin is a host-absolute path — this machine only                                                                                                    | —                                                                                                                                                                 |
| `pin/certified`              | every published module pin is certified against the core pin                                                                                                  | a relevant config, local import map or source file could not be inspected                                                                              | a module pin is unknown, certified against a different core, a published module with no published core pin, two core versions, or the same module at two versions |
| `pin/dependencies`           | shared dependency pins match the ones this build resolves                                                                                                     | one differs — the package would load twice, at two versions                                                                                            | —                                                                                                                                                                 |
| `pin/version-coherent`       | no published version (path/vendor pin), or every published specifier names one version and it is the one reading them                                         | they all name one version, but not the one you ran — the app is pinned to a different release than this CLI — or a file in that scan could not be read | the scanned files name two or more published versions                                                                                                             |
| `db/postgres`                | no `DATABASE_URL` (the PGlite dev shape), or PostgreSQL 16+                                                                                                   | —                                                                                                                                                      | the URL is unreachable, or the server is older than 16                                                                                                            |
| `db/pgvector`                | the extension is available                                                                                                                                    | unavailable — a `vector()` field will fail `CREATE EXTENSION`                                                                                          | —                                                                                                                                                                 |

`pin/certified` checks declared import-map pins and static module references in
TypeScript app files, including re-exports and identifiable dynamic imports. It
applies Deno import mappings, including scoped mappings and local import map
files. The workspace root supplies scoped bindings. A member's imports override
bindings at that member's directory scope. From a member directory doctor checks
that member's effective pins. This check applies when a published capability
module is pinned. `pin/version-coherent` also checks projects that use only
Core.

Doctor checks the effective `deno task` set from both `deno.json`/`deno.jsonc`
and `package.json` scripts. A same-named Deno task wins; package scripts are
fallbacks, just as they are for `deno task` itself. `env/path-shape` reads those
commands, not the raw file text: a named `--allow-run=` in a package script
warns when the deno directory is off PATH, and a comment that only mentions the
flag does not.

An app with no `start` task in either file passes `tasks/least-privilege`:
nothing is claiming to be the production serve command. An app with no
`Dockerfile` passes `dockerfile/least-privilege` the same way — nothing claims a
container CMD. A `Dockerfile` that is present but cannot be read does not pass:
the check warns that least-privilege was not checked. `pin/version-coherent`
reports unreadable paths and warns if the available pins otherwise pass. Its
scan includes the app config, workspace member configs, app source and the
`Dockerfile`. For the least-privilege check, doctor reads the Dockerfile's
**final stage** (after the last `FROM`, `#` comments stripped): the last `CMD`
must match `\blaunch\b` and must not grant `-A` / `--allow-all`, any
`ENTRYPOINT` in that stage must not grant `-A` either, and the last `USER` must
be `deno`. It does not follow a shell form that hides `launch` behind a wrapper
script name. Every OTHER effective task that runs your own code (`dev`, `test`,
a `deno run`/`deno test` that is not a hazelnut CLI) is checked the same way,
because the inner loop runs the code you just wrote and a blanket grant there
hands it your whole machine. A scaffolded app is born with those tasks named
(`--allow-net --allow-env --allow-read --allow-write=. --unstable-cron --unstable-no-legacy-abort`);
widen one only when you know which capability you are adding and why. The tasks
that run the kit's own tooling rather than your code are build tools and are not
checked. Routing `start` through [`hazelnut launch`](./launch.md) is the fix
there, because the grant set is then derived on every start rather than written
once and left to rot.

## The static-rung check

`lint/static-rung` is reported when your tasks run a hazelnut CLI that carries a
lint plugin URL `doctor` can name: a pinned source checkout, or a published
specifier whose `deno.json` names that package's `./lint` export. The check is
absent from the report when there is no hazelnut CLI task, or no plugin URL to
confirm — a pin that is only a command name, with nothing to resolve.

A published-module pin still wires the package's `./lint` export in `deno.json`
(so `deno lint` and `verify` see the floor), and `doctor` reports this check for
that pin the same way it does for a source checkout.

| Check              | ok                                                                | warn                                                                                                          | fail |
| ------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---- |
| `lint/static-rung` | `lint.plugins` names the plugin, and nothing narrows what it sees | it is not named, or `lint.exclude` / a top-level `exclude` / `lint.include` / `lint.rules.exclude` narrows it | —    |

The plugin's rules run only inside `deno lint`. No verb spawns it for you, so an
app whose `lint.plugins` omits the plugin runs none of them: `deno lint` stays
green on the builtin rules alone and reports nothing missing. Add the plugin to
`lint.plugins` in `deno.json`, or accept the gap knowingly.

Naming the plugin is not the whole answer, because other keys narrow it after
the fact:

- `lint.exclude` drops whole paths from the scan. Your tests are usually where a
  fabricated actor or a raw SQL string hides most quietly, so excluding them
  hides exactly the code worth checking.
- A top-level `exclude` is the same darkening one key up — Deno applies it to
  `deno lint` too.
- `lint.include` is the narrowing inverted: the scan sees only what the
  allowlist names.
- `lint.rules.exclude` switches a **named rule off across the entire app**.

Those are yours to set. `doctor` names what each one takes away so the choice
stays visible in the report rather than only in the file. If you see this
warning and did not mean to narrow anything, drop the key.

One thing `doctor` cannot see: a `// deno-lint-ignore-file` comment at the top
of a source file switches rules off for that file, and a bare one with no rule
named switches off **all** of them. `deno lint` cannot report a suppression —
the report is what it suppresses. Name the rules you are suppressing, one per
reason, so a reader can weigh each; a bare directive leaves nothing to weigh.

## Output and exit codes

Every non-`ok` line carries a `fix:` action. The last line summarises, and the
exit code follows the failures only:

| Result          | Exit |
| --------------- | ---- |
| any `✗` (fail)  | 1    |
| warnings only   | 0    |
| everything `ok` | 0    |

Warnings do not block. They name something that will bite later — a serve task
missing `--unstable-cron` that an in-process scheduler refuses at boot
(`scheduler: "external"` does not use Deno.cron), a `vector()` field that cannot
`CREATE EXTENSION` — and leave the decision to you.
