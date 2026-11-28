# Versioning and support

> **Reference** — for anyone pinning Hazelnut in a project. What a version
> number promises, how long a line is supported, and what an upgrade costs.

Maintained by one person. No support contract, no maintenance branches.

## Version numbers

|       |                                      |
| ----- | ------------------------------------ |
| MAJOR | your app must change                 |
| MINOR | additive, in the precise sense below |
| PATCH | fixes only                           |

A Breaking change — including a removed call shape, a renamed declaration key,
or a boot refusal that used to accept — is a MAJOR (or, while the line is still
`0.x`, a MINOR). A PATCH does not ask you to edit your app. The GitHub Release
body for a tag follows that class (`§release-class`).

**No deprecation dual-path.** Removals take effect in the version that ships
them; the old form is a hard error that names its replacement, never a second
working path kept alongside.

**Your protection.** Pin exactly and commit `deno.lock`. The scaffold does both,
so an upgrade happens on a day you chose. Read the release body and its own diff
before you take a bump. A PATCH has no Breaking section.

**Upgrade one step at a time.** If you need a multi-version jump, read the
intervening releases and rehearse their ordered changes on a restored copy of
your schema and data. Check the migration ledger, resume interrupted work, and
test the old and new process pins against each shared schema before scheduling
the cutover.

**Support covers the latest major line.** Security fixes ship in tagged
releases. There is no guaranteed backport or response time for a held pin. Check
an advisory's affected pins and fixed tag against your lock. If the fix crosses
a breaking release, include its migration and process restart order in the patch
plan.

The core pin is written in more than one place: `deno.json`'s `imports` map,
every CLI task line, `lint.plugins`, and, when you deploy the scaffolded
container, the `Dockerfile` cache command and `CMD`. Move them together.
`hazelnut doctor` and `deno lint` both refuse a tree that names two or more
published versions; a leftover `Dockerfile` `CMD` is one of the seats they read,
not a silent exception.

### How to bump the pin {#pin-upgrade}

Update the pin in every project file that names it, then refresh the lock.

Before editing, run the target version's `doctor` from your app root. When the
tree is coherent at an older version, the version warning lists the locations
that still name the old pin, including the config keys and source files. Review
these locations before changing the imports, task lines, lint plugin, image
cache command and image entry point. Review dependency changes and the lock
separately.

1. Read the GitHub Release body for the tag you are taking. A PATCH body has no
   Breaking section; a MINOR while `0.x` may (`§release-class`).
2. Replace the old pin with the new one in every seat that names
   `@hazelnut/core@<version>`: `deno.json` `imports`, every CLI task line,
   `lint.plugins`, the `Dockerfile` cache command and `CMD`, and any test file
   that embeds the specifier. `pin/version-coherent` catches a _mixed_ tree; a
   uniformly-stale test file is silent.
3. Run `deno install` from the app root with a writable lockfile so it records
   the new pin. For a just-published version, see
   [Dependency age](#dependency-age-dependency-age).
4. If the Release body's Upgrade section names a schema change, run
   `hazelnut migrate ./app.ts generate`, review the plan, commit it, and `apply`
   it before the new pin serves traffic. New code against an unmigrated database
   can fail on a column it expects, and a rolling deploy runs old and new code
   against the same tables.
5. `deno task doctor`. A new scaffold removes its temporary
   `minimumDependencyAge: 0` after `deno cache` successfully warms the lock. If
   cache failed, retry it first, then remove the field (or set it back to `24`)
   — doctor warns while it is zero. Existing apps may need to remove an older
   scaffold's field manually.
6. Run the app's usual CI tasks while the lockfile is writable. If you build the
   scaffolded container, run the Dockerfile's frozen cache command too. Review
   and commit the final lockfile with the pin, then repeat the checks with the
   lock frozen.

For an upgrade from before 0.74.0, a reference using `onDelete: "set-null"` may
change from a database-owned action to a framework-owned sweep. Before applying
that migration, pause and drain old writers and other processes that can delete
the parent. An old writer still running after the FK action changes can receive
a conflict instead of detaching children. Generate and review the whole
migration: replacing the constraint can require `--allow-destructive`, and the
migration may contain other changes too. Apply it before enabling new traffic,
then resume only compatible processes. For rollback, stop parent deletes again
and review a forward migration that restores the old database action before
restarting old writers. Restoring the constraint cannot reconstruct prior child
references or reverse versions already advanced by the sweep. Rehearse both
directions with representative data and measure how long the replacement waits
for a lock.

### Drizzle RC6 snapshot upgrade

Pin the app's Drizzle ORM and Kit imports to the same RC6 release. The CLI uses
Kit's PostgreSQL API to read incremental snapshots, so add its subpath to the
same import map:

```json
{
  "drizzle-orm": "npm:drizzle-orm@1.0.0-rc.6",
  "drizzle-orm/": "npm:/drizzle-orm@1.0.0-rc.6/",
  "drizzle-kit": "npm:drizzle-kit@1.0.0-rc.6",
  "drizzle-kit/api-postgres": "npm:drizzle-kit@1.0.0-rc.6/api-postgres"
}
```

For a committed format 8 or 9 history, run Kit's snapshot upgrade from the app
root before generating or renaming a migration. Substitute your migration
directory for `./drizzle` if you use a custom one.

```sh
deno run --allow-read --allow-write=./drizzle --allow-env --allow-sys npm:drizzle-kit@1.0.0-rc.6 up --dialect postgresql --out ./drizzle
```

Run this on a clean, linear history. Review and commit the format 10 snapshots
with the dependency update. The conversion preserves snapshot IDs and parent
links. Confirm that each `migration.sql` is byte-identical so deployed ledger
hashes stay valid. This step only updates files and requires no database
connection. Run `deno task migrate drift`, then proceed with generation and the
app's CI. A format 10 history and a fresh app can skip this conversion. Apply
replays format 9 SQL and compares a temporary copy of its baseline with the
declarations. Convert format 8 before applying to get a complete baseline check.
If branches carry format 9 forks, resolve each branch on its original pin before
the upgrade.

After a framework bump, run `deno task migrate generate` even when `drift`
passes. PostgreSQL functions and triggers added by Hazelnut can require a
forward migration with an empty Drizzle schema diff. Review and commit the
generated SQL before the apply step. Retain the original applied SQL bytes.

PGlite 0.6 uses PostgreSQL 19. The scaffold's default in-memory database starts
fresh. If you keep a PGlite 0.5 data directory, stop writers, export a logical
SQL dump using the 0.5 instance, and restore it into a new 0.6 directory with
the required extensions available. Check your rows and indexes before switching
the application to the new directory. Keep the original for rollback. See the
[PGlite upgrade procedure](https://pglite.dev/docs/upgrade).

If application code imports `postgres` directly, review the
[postgres.js v4 changes](https://github.com/porsager/postgres/blob/master/CHANGELOG.md)
when moving the pin to `npm:postgres@4.1.1`. For example, pass JavaScript arrays
directly with their PostgreSQL type expressed in SQL, and expect custom array
parsers to receive the full PostgreSQL array literal.

Capability modules (`@hazelnut/ai`) move only when their certification against
this core changed; `hazelnut doctor` fails an uncertified pair.

### Idempotency claims in 0.76.0 {#idempotency-076}

Upgrading from 0.75.0 to 0.76.0 can change the stored operation name from
`<resource>.<op>` to `<module>.<resource>.<op>` on module-aware dispatch.
Existing claims keep their original name. When the name changes, reusing the
same client key after the cutover can run a write again, even for an app with
one module. Pause new keyed writes and drain pending writes and retries on the
old pin before switching traffic. For requests with an uncertain outcome, check
your application records and resolve the original result before sending another
write. Keep the old claims for reconciliation. The short operation name contains
no historical module identifier. If application records leave the original
outcome unresolved, hold that request for review.

### Persisted results across codec upgrades

Upgrading from a pin before 0.73.0 changes future calendar reads; it does not
rewrite completed workflow journal results or previously issued keyset cursors.
A stored timestamp may already be a zoned ISO string produced from the old
process timezone. Replaying it into a timezone-free timestamp can shift the wall
clock; an old timestamp cursor can repeat rows. Before upgrading, inventory
unfinished workflows and retained payloads. Drain compatible runs with the old
pin, or pause them for an application-reviewed conversion using the original
schema and timezone meaning. Preserve original journal evidence; do not blindly
strip a Z suffix, apply new Date(), or rewrite completed steps in place. Retire
old calendar-key cursors and restart pagination after the cutover. Test a saved
old result and cursor under the actual process timezone; changing the package
pin alone does not migrate persisted JSON.

## What "additive" means {#lane-contract}

Not a judgement call. Three public surfaces each carry a committed lock, and a
change is checked against it:

| Surface   | MINOR may                                                          | MAJOR is required for                                                                                                    |
| --------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| **HTTP**  | add a route; add an optional query parameter or field              | remove or rename a route; change a status code; change the response envelope; switch pagination style                    |
| **MCP**   | add a tool or prompt; add an optional argument; widen a read shape | remove one; retype an argument; add a required argument; narrow a shape; reword a description; change an annotation hint |
| **Event** | add a topic; add a payload field                                   | remove a topic; remove or retype a payload field                                                                         |

Two rows surprise people:

- **A reworded MCP description is breaking.** To an agent a description is
  executable instruction — changing it changes behaviour, whatever the diff
  looks like.
- **The lock is the unit, not the source.** A refactor that leaves every
  projected shape identical is not a version event, however much code moved.

## Release body {#release-class}

The GitHub Release for a tag is cost disclosure for that number, not a launch
post.

| Class | The body                                                    |
| ----- | ----------------------------------------------------------- |
| PATCH | no `Breaking` section — the app does not edit               |
| MINOR | additive; while `0.x`, also the class that carries Breaking |
| MAJOR | after `1.0`, Breaking lives here                            |

A PATCH that lists Breaking is a mis-numbered MINOR (or MAJOR). Read the body
that shipped with the tag you are taking, not a summary written about it.

## Releases

- **A release is a tag**, published by a workflow rather than from a
  maintainer's machine, so what is published traces to a commit.
- **A published version is never replaced.** If a release is wrong, the answer
  is a new version; a withdrawn one stays downloadable for whatever already
  depends on it. Treat every version number as permanent.
- **Dependencies are pinned exactly**, never to a range, with the hashes in
  `deno.lock`.

## Dependency age {#dependency-age}

Deno refuses to install a JSR package younger than 24 hours. That wall applies
to the CLI you acquire **and** to the pin `new` writes into the app.

- **Acquire.** The handbook's `new` command names no version, so you get the
  newest release that has cleared the window. To take a version published in the
  last day, pass `-c deno.json` with `{ "minimumDependencyAge": 0 }`.
- **INIT / upgrade.** The scaffold template carries `minimumDependencyAge: 0`
  only while INIT caches a just-published pin. After `deno.lock` is warm, `new`
  removes it before handing over the app, so later adds use Deno's default age
  floor. If INIT could not warm the lock, the field stays for the printed retry;
  remove it after that succeeds. An existing app may need the same field
  temporarily when resolving a release younger than a day.

An already-scaffolded app that dies on the age wall adds the same field. Waiting
a day also works.

- **Warm cache.** Unpinned acquire plus the opt-out can still resolve
  yesterday's latest if JSR metadata is cached. `new` prints the version it
  resolved; if that is older than the pages you are reading, re-run the same
  command with `--reload --no-lock`.

## Packages {#packages}

`@hazelnut/core` is the product pin — the number `/version` reports. Capability
modules (`@hazelnut/ai`, and any later public module) have their own version.
Each module version is certified against exactly one core version.

Pin each package you use, exactly. A module-only fix does not bump core. A core
change is when every runtime module you pin has to move: its certification
changed. `hazelnut doctor` fails a pair that was never certified.

A release tag names one package. `v<core-version>` publishes core;
`<module>@<module-version>` publishes that module. Unchanged members are not
republished.

## Reporting a security issue

Do not open a public issue. Use GitHub's private vulnerability reporting on the
[repository](https://github.com/Hazelnut-17/hazelnut) (Security → Report a
vulnerability).

A security fix ships as its own tagged release, named as such — never folded
quietly into an unrelated bump.
