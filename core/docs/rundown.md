# Rundown

> **How-to** — for a developer building on Hazelnut. Task-oriented: find the
> concern, use the one supported way. If you have never booted the framework,
> follow the [Quickstart](./QUICKSTART.md) first — it is fifteen minutes and
> this page assumes it.

Every snippet below is real API, compiled against the shipped surface before
this page is published.

The [door map](./door-map.md) records exact ctx, HTTP, MCP and typed-client
contracts, including features with no automatic wire door.

## What you get

You write **one `defineResource`** per entity. Its types and Postgres schema
derive at boot, **by composition — nothing is generated to disk**. Custom
handlers are separate `defineOp` declarations, attached to a resource; you
choose which operations to mount on HTTP and which to expose as MCP tools:

- the **four TypeScript faces** — `Insertable`, `Updatable`, `Row`, and the
  read-shape (all inferred, never written to a file);
- the **declared HTTP routes** (list GET + QUERY, find, create, collection bulk
  create via a JSON-array POST, collection bulk update via PATCH, single-row
  update/delete, plus any custom operation);
- the **Postgres schema** (columns, indexes, the framework's own tables);
- the **operation pipeline** (validate → policy → transaction → handler →
  `Result`) that every write flows through.
- the **curated MCP tools** — only operations named under `mcp:` become tools; a
  mounted HTTP route does not publish one to agents.

Because it all derives, there is no watcher and no generated code to keep in
sync. Change the declaration and everything re-derives at the next boot.

## One way per concern {#sole-ways}

Hazelnut holds a **single supported path per concern** — no legacy facade, no
"modern vs classic" pair, no dual init. Scan this table before reaching for a
pattern: if what you are about to write is not in the middle column, you are
about to hand-roll something the framework already owns.

| Concern                            | The one way                                                                                     | Where                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------- |
| Declare an entity                  | `defineResource`                                                                                | §2                          |
| Link two entities                  | `references` / `owns` / `relates`                                                               | §2                          |
| A maintained aggregate             | `rollups` + `count` / `sum` / `avg`                                                             | §8                          |
| Group entities                     | `defineModule`                                                                                  | §5                          |
| Boot the app                       | `createApp`                                                                                     | §3                          |
| Project config / secrets           | `defineConfig` (env read at YOUR config site)                                                   | §3                          |
| Non-CRUD behaviour                 | `defineOp` on the resource's `operations`                                                       | §6                          |
| Who may call                       | `http: "policy"` + perms                                                                        | §7                          |
| Which existing rows they may touch | `rowPolicy` (reads and row-addressed writes; new ownership is authored in the create operation) | §7                          |
| Tenant/row partitioning            | `scope`                                                                                         | §7                          |
| Identity                           | `defineAuth`                                                                                    | §7                          |
| Email + password login             | `passwordLogin` + `passwordAuthResolver`                                                        | §7                          |
| A permission vocabulary            | `derivePerms`                                                                                   | §7                          |
| A perm key no resource seeds       | `definePerms`                                                                                   | §7                          |
| Legal state changes                | `transitions` + `ctx.transition`                                                                | §8                          |
| Field-level secrecy                | `encrypted`                                                                                     | §8                          |
| A narrowed / cross-module read     | `defineView`                                                                                    | §5                          |
| A maintained read projection       | `defineReadModel`                                                                               | §5                          |
| Tell other modules                 | `emits` + `ctx.emit` (transactional outbox)                                                     | §9                          |
| React to an event                  | `defineSubscriber`                                                                              | §9                          |
| Work on a schedule                 | `defineJob` (one committed claim per observed tick)                                             | §9                          |
| A durable work queue               | `defineWorker` (pull, retry, dead-letter)                                                       | §9                          |
| Long work a caller polls           | `defineTask` (submit, then poll a result)                                                       | §9                          |
| Multi-step durable process         | `defineWorkflow`                                                                                | §9                          |
| Call OUT to a third party          | `defineWebhook` (SSRF floor + HMAC)                                                             | §9                          |
| Raw SQL the repo can't express     | a `queries/` file + `ctx.query(sql, params)`                                                    | §4                          |
| Another SQL database               | `datasources` + `ctx.datasource(name)`                                                          | §10                         |
| Agent-callable surface             | `mcp` curation on the resource                                                                  | §2                          |
| A reusable prompt over MCP         | `definePrompt`                                                                                  | §2                          |
| Read an older stored event         | `defineUpcaster`                                                                                | §9                          |
| Call your API from TypeScript      | `hazelnutClient`                                                                                | §3                          |
| Breaking API shape change          | `defineVersion`                                                                                 | §13                         |
| Test an operation                  | `testCtx` (real or shallow)                                                                     | §11                         |
| Test one module in isolation       | `moduleSlice`                                                                                   | §11                         |
| Change the DB schema               | `hazelnut migrate` (never on boot)                                                              | [migrate](./cli/migrate.md) |
| Serve in production                | `hazelnut launch` (derives least-privilege)                                                     | [launch](./cli/launch.md)   |
| Check the environment              | `hazelnut doctor`                                                                               | [doctor](./cli/doctor.md)   |

**When none of these fits**, the sanctioned escape hatches are explicit, not
improvised: raw SQL in a `queries/` file run through `ctx.query` (§4), a
project-built client inside an operation, or your own Deno lint plugin. Reaching
for one is a normal outcome; quietly re-implementing a row above it is not.

## 1. Setup

Hazelnut is a Deno library. A project's `deno.json` maps the import and the
stack. **`hazelnut new` emits this initial template** — INIT removes its
temporary `minimumDependencyAge: 0` after the dependency lock warms, before
handing over the app. Do not hand-write a divergent copy. The scaffold uses
`nodeModulesDir: "auto"` to install the matched Drizzle ORM and Kit packages for
offline migrations.

<!-- @conformance:scaffold file=deno.json build=core -->

```json
{
  "imports": {
    "hazelnut": "file:///path/to/hazelnut/src/mod-core.ts",
    "hazelnut/query": "file:///path/to/hazelnut/src/surface/query.ts",
    "hazelnut/async": "file:///path/to/hazelnut/src/surface/async.ts",
    "hazelnut/crypto": "file:///path/to/hazelnut/src/surface/crypto.ts",
    "hazelnut/faces": "file:///path/to/hazelnut/src/surface/faces.ts",
    "hazelnut/schema": "file:///path/to/hazelnut/src/surface/schema.ts",
    "hazelnut/": "file:///path/to/hazelnut/src/",
    "@hazelnut/core": "file:///path/to/hazelnut/src/mod-core.ts",
    "@hazelnut/core/query": "file:///path/to/hazelnut/src/surface/query.ts",
    "@hazelnut/core/async": "file:///path/to/hazelnut/src/surface/async.ts",
    "@hazelnut/core/crypto": "file:///path/to/hazelnut/src/surface/crypto.ts",
    "@hazelnut/core/faces": "file:///path/to/hazelnut/src/surface/faces.ts",
    "@hazelnut/core/schema": "file:///path/to/hazelnut/src/surface/schema.ts",
    "@hazelnut/core/": "file:///path/to/hazelnut/src/",
    "@babel/parser": "npm:@babel/parser@8.1.3",
    "@modelcontextprotocol/sdk/": "npm:/@modelcontextprotocol/sdk@1.32.2/",
    "zod": "npm:zod@4.6.7",
    "hono": "npm:hono@4.13.23",
    "hono/": "npm:/hono@4.13.23/",
    "drizzle-orm": "npm:drizzle-orm@1.0.0-rc.6",
    "drizzle-orm/": "npm:/drizzle-orm@1.0.0-rc.6/",
    "drizzle-kit": "npm:drizzle-kit@1.0.0-rc.6",
    "drizzle-kit/api-postgres": "npm:drizzle-kit@1.0.0-rc.6/api-postgres",
    "@electric-sql/pglite": "npm:@electric-sql/pglite@0.6.1",
    "@electric-sql/pglite/contrib/btree_gist": "npm:@electric-sql/pglite@0.6.1/contrib/btree_gist",
    "@electric-sql/pglite-pgvector": "npm:@electric-sql/pglite-pgvector@0.1.1",
    "@noble/hashes/": "jsr:/@noble/hashes@2.4.0/",
    "postgres": "npm:postgres@4.1.1",
    "@std/assert": "jsr:@std/assert@1.0.19",
    "fast-check": "npm:fast-check@4.11.0",
    "pgsql-ast-parser": "npm:pgsql-ast-parser@12.0.2"
  },
  "nodeModulesDir": "auto",
  "minimumDependencyAge": 0,
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true
  },
  "fmt": {
    "exclude": [
      "drizzle"
    ]
  },
  "lint": {
    "plugins": [
      "file:///path/to/hazelnut/src/invariants/lint-floor.ts"
    ]
  },
  "tasks": {
    "dev": "HAZELNUT_DEV=1 deno run --allow-net --allow-env --allow-read --allow-write=. --unstable-cron --unstable-no-legacy-abort --watch main.ts",
    "start": "deno run --allow-read --allow-env --allow-run=deno,deno.exe -c deno.json file:///path/to/hazelnut/src/cli/hazelnut-core.ts launch ./app.ts --entry main.ts",
    "test": "deno task migrate drift && deno test --allow-net --allow-env --allow-read --allow-write=. --unstable-cron --unstable-no-legacy-abort --allow-run=deno,deno.exe",
    "test:pg": "deno eval --allow-read=. --allow-run=deno,deno.exe --allow-env --allow-net --allow-write=. 'const envArgs = []; try { const local = await Deno.lstat(\".env\").catch((error) => { if (error instanceof Deno.errors.NotFound) return undefined; throw error; }); if (local) { const file = local.isSymlink ? await Deno.stat(\".env\") : local; if (!file.isFile) throw new Error(\"expected a regular file\"); await Deno.readTextFile(\".env\"); envArgs.push(\"--env-file=./.env\"); } } catch (error) { console.error(\"test:pg: could not read .env (\" + error.message + \")\"); Deno.exit(2); } const args = [\"test\", ...[\"--allow-net\",\"--allow-env\",\"--allow-read\",\"--allow-write=.\",\"--unstable-cron\",\"--unstable-no-legacy-abort\",\"--allow-run=deno,deno.exe\"], ...envArgs, \"--\", \"--real-pg\"]; const child = new Deno.Command(Deno.execPath(), { args, stdin: \"inherit\", stdout: \"inherit\", stderr: \"inherit\" }).spawn(); Deno.exit((await child.status).code);'",
    "verify": "deno run --allow-read --allow-write=. --allow-env --allow-run=deno,deno.exe -c deno.json file:///path/to/hazelnut/src/cli/hazelnut-core.ts verify ./app.ts",
    "add": "deno run --allow-read --allow-write=. --allow-env --allow-run=deno,deno.exe -c deno.json file:///path/to/hazelnut/src/cli/hazelnut-core.ts add",
    "doctor": "deno run --allow-read --allow-write=. --allow-env --allow-run=deno,deno.exe,git --allow-net -c deno.json file:///path/to/hazelnut/src/cli/hazelnut-core.ts doctor",
    "migrate": "deno run --allow-read --allow-write=. --allow-env --allow-run=deno,deno.exe,git --allow-net -c deno.json file:///path/to/hazelnut/src/cli/hazelnut-core.ts migrate ./app.ts",
    "audit": "deno audit",
    "ci": "deno lint && deno check . && CI=1 deno task verify && deno task test",
    "ci:full": "deno task ci && deno task audit"
  }
}
```

> **Path shown is illustrative.** `file:///path/to/hazelnut/src` stands for
> wherever your framework checkout actually lives; the scaffolder writes the
> real absolute path. Read the shape, not the location. The generated `test:pg`
> task passes `--env-file` only when `.env` is in the app directory. A missing
> file does not load one from a parent directory.

> **On Windows the run grants differ.** `--allow-run=deno,deno.exe` above is the
> Unix form. On Windows `hazelnut new` writes a bare `--allow-run` instead: when
> the shell's PATH drops the deno directory — git-bash and MSYS do — a NAMED
> grant cannot resolve the binary at all, and every task carrying one refuses to
> spawn. If you copy these lines onto Windows by hand, widen them the same way.

**The pin follows how you acquired the framework.** A checkout gives the
`file://` shape above — the pin is machine-absolute, so the app is not portable
until you vendor or re-pin it. `--vendor` copies the framework into
`.hazelnut/modules/` (omitting `tests/` directories) and pins it relatively
instead, which is the portable shape. A registry pin (`jsr:…`) collapses every
framework import entry and every task line to one published specifier — a
checkout needs an exact key per concern barrel, a published package exports them
itself — and is what you get when you ran `new` from a published package.

**The `lint.plugins` entry is the safety floor**, and `deno lint` in your `ci`
runs it. It points at the pinned tree's floor plugin — rules that refuse the
mistakes a type checker cannot catch: interpolating a value into SQL, a custom
read that skips its row rule, fabricating an actor, a spec that passes its
`impl ⊨ spec` check by saying nothing. Leave the entry alone, and leave the
`lint` block without an `exclude` or an `include` — narrowing either is a gap in
what your own `deno lint` checks. `hazelnut doctor` tells you if it is missing.
Both CLI builds also execute this floor independently during `verify`, over the
complete source corpus with a framework-owned config. App CI selectors cannot
silence that run; incomplete execution refuses coverage. See
[`verify`](./cli/verify.md) for its source mirror, grants and test-fixture
exemption boundary.

The CLI tasks resolve the pinned tree through `deno run` — nothing to install
first.

**Every dependency is pinned exactly**, never to a range, so a bump is an edit
rather than a float. `drizzle-orm` must match the framework's own pin or you
resolve two Drizzle builds. Several entries look optional and are not:

| Entry                                     | Why it must be there                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `fast-check`                              | backs a CLI task that runs in **your** import map                                  |
| `pgsql-ast-parser`                        | same                                                                               |
| `@electric-sql/pglite/contrib/btree_gist` | backs `testCtx({ app })` and temporal no-overlap tests through **your** import map |
| `@electric-sql/pglite-pgvector`           | so a `vector` field works on PGlite with no edit                                   |
| `@noble/hashes`                           | the Argon2id a `password()` field is hashed with                                   |

**Commit `deno.lock` in the same change as the pin** — that is what makes CI
resolve the bytes you tested against.

Run the app's usual CI tasks while updating the lockfile. Even after
`deno install` updates the pin, Deno may add dependency entries when
`migrate drift` first loads the new CLI. Review the final lockfile diff and
repeat the checks with the lock frozen.

**`deno task ci` is the verdict you run in the loop** — lint, type-check,
`verify`, the committed-`drizzle/` staleness gate, and your tests. The standard
scaffold can run it offline once its dependencies are cached. On a fresh runner,
run `deno task ci` once while registries are reachable and retain that Deno
cache. A frozen `deno install` can leave code used by the lint plugin or CLI
uncached.

`deno task audit` reads that lock against the advisory database. It fails when
the feed is unreachable rather than passing, which is the point: a scanner that
reports clean when it could not look turns "unknown" into "clear" on every run.
That is why it is not in the offline lane above — it lives in
`deno task ci:full`, which runs that lane and then the scan. Run it before you
release, and in whatever pipeline gates a merge. When it reports a vulnerable
package, the fix is a pin bump plus `deno install` to move the lock — editing
the pin alone leaves the old resolution in place and the audit still red.

### Other pin shapes

`--vendor` copies the framework source into the app, omitting `tests/` (portable
hand-over); `--local <repo>` points at a checkout. See [`new`](./cli/new.md).

### The stack {#stack}

**Deno 2.x · Hono · Zod 4 · Drizzle + drizzle-kit · PostgreSQL 16+ · `Deno.cron`
plus a Postgres transactional outbox · `Result` · OpenTelemetry · `Deno.test` +
fast-check.**

Not configurable — the guarantees depend on them. PostgreSQL 16+ is checked at
readiness, not assumed.

### Where each import comes from

There are three shapes, and the shape tells you what you are reaching for.

<!-- @conformance:ts imports=createApp,defineResource,eq,owned,testCtx -->

```ts
import { createApp, defineResource } from "hazelnut"; // 1. declare an app and boot it
import { eq, owned } from "hazelnut/query"; //           2. one concern, curated
import { testCtx } from "hazelnut/test.ts"; //           3. a direct path — plumbing
```

**1. `hazelnut` carries the authoring verbs, the `Result` seam and the authz
vocabulary.** The first rung is twelve symbols: `defineResource`,
`defineConfig`, `createApp`, `applySchema`, `pgliteDb`, `postgresDb`,
`defineOp`, `requires`, `ok`, `err`, `OpDecl`, and `Ctx`. They put a CRUD
backend and one guarded operation on the HTTP and agent doors, including an
explicit domain-error result for its authentication boundary. The ownership
`rowPolicy` shorthand keeps the starter rule at no extra import: it narrows each
row by its own owner rather than asking a claim question.

The next app boundary adds seven concepts: `defineModule`, `Result`,
`defineAuth`, `derivePerms`, `userActor`, `can`, and `all` from
`hazelnut/query`. They add a named module boundary, an auth resolver, identity
vocabulary, and the first claim-based rule. A resource that is not
`scope`-partitioned needs that last rule because its `rowPolicy` is then the
only thing standing between a read route and the whole table; "is there an
actor" is not a rule that narrows.

**2. Every other concern is a named subpath**, and each is a curated barrel:

| import from       | reach for it when                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| `hazelnut/query`  | you ask a question of a row — the Where algebra, rowPolicy fragments, the column and relation vocabulary             |
| `hazelnut/schema` | column vocabulary a declaration writes — `dbType`, `file`, `money`, `password`, `translatable`                       |
| `hazelnut/async`  | work outlives the request — queues, events, cron, workflows, webhooks, read models                                   |
| `hazelnut/crypto` | secrets at rest and the identities that unlock them — KMS, the password recipe, embeddings, throttling               |
| `hazelnut/faces`  | you consume a projected face — the MCP tool surface, the OpenAPI document, the typed client, the observability seams |

A symbol lives in exactly one of them, so there is never a choice about where to
import it from. Your editor's completion list for `hazelnut` stays short because
of it.

**3. A specifier with a FILE on the end is a direct path** — `hazelnut/test.ts`,
`hazelnut/data/repo.ts`. Those are raw modules, deliberately off the curated
surface; reaching one is a conscious act, and this guide says so wherever it
teaches one. A concern subpath is never a directory name, so the bare word and
the file path can never be mistaken for each other.

Your imports are identical in both build shapes — the `hazelnut` alias resolves
to the same core barrel either way. What the scaffolder writes differently is
the CLI its task lines call, and which lint plugin its `lint.plugins` names —
the core floor for a core build, the full plugin for a verify one.

## 2. Your first resource

<!-- @conformance:resource -->

```ts
// product.resource.ts  (the `*.resource.ts` suffix is the declaration-file convention the lint rules enforce —
// a `defineResource` in a plain `domain.ts` is a lint error)
import { type Actor, can, defineResource } from "hazelnut";
import { none, shared, unsafeRowPolicy } from "hazelnut/query";
import { z } from "zod";

export const product = defineResource({
  name: "product",
  // Spell a string subtype at TOP LEVEL — `z.uuid()`, `z.iso.datetime()`, `z.email()`. Chained off
  // `z.string()` it is refused at declaration (`zod/format-canonical`) and the error names the rewrite.
  schema: z.object({ name: z.string(), seats: z.number().int() }),
  // `versioning` has no default: `false` is last-write-wins, `true` CAS-guards both update and delete.
  features: { timestamps: true, versioning: false },
  rowPolicy: unsafeRowPolicy((actor: Actor | null) =>
    // A catalogue: every grantee sees the same products, deliberately. `shared()` lowers exactly as
    // `all()` and is the written decision — boot refuses a bare `all()` here, because it cannot tell a
    // catalogue from a leak.
    can(actor, "product:list") ? shared() : none()
  ),
  http: {
    list: { policy: "policy", columns: ["id", "name", "seats"] }, // deny-by-default; name every wire field
    find: { policy: "policy", columns: ["id", "name", "seats", "created_at"] }, // ask for a framework column by name
    create: "policy",
  },
  mcp: { list: { describe: "List products.", shape: ["id", "name", "seats"] } },
});
```

Every route above is closed, which is the posture `hazelnut new --example` emits
too. The row rule is where the two part: `--example` seeds a resource that
narrows on the row's own owner (`rowPolicy: "owner_id"`, over
`features: { scope: true }`), while a catalogue like this one hands every
grantee the same rows, deliberately.

Ownership — the common case — has a one-word form. A bare column name IS the
rule:

<!-- @conformance:ts imports=defineResource -->

```ts
export const note = defineResource({
  name: "note",
  schema: z.object({ body: z.string(), owner_id: z.string() }),
  features: { versioning: false },
  rowPolicy: "owner_id", // this caller sees the rows they own; anonymous sees none
  http: {
    list: { policy: "policy", columns: ["id", "body", "owner_id"] },
  },
});
```

No import, and the column is checked against this resource's own schema, so a
typo is a compile error rather than a rule that quietly matches nothing. Reach
for the function form when the rule is more than ownership — a composition, a
permission test, a catalogue. Start from the narrowing rule; reach for
`shared()` only once you can name who the catalogue is for. Open a route later
still, and only once you can name who you are opening it to.

Write the row rule as a question about the ROW — which of these rows are this
caller's — never as a question the permission already answered.
`can(actor, "product:list") ? all() : none()` asks "may they in" a second time
and "which rows" never, so every grantee reads every other grantee's rows. A
null-check has the same hole from the other side: an unauthenticated request
reaches the policy carrying an anonymous actor, not nothing, so
`actor ? all() : none()` narrows nobody either — and a `"policy"` read has no
permission gate behind the rowPolicy to catch it. Ownership spelled
`actor ? { owner_id: actor.id } : none()` is the same class: the anonymous
principal is not null, so every unauthenticated caller shares one
`owner_id = "anonymous"` bucket. Write `rowPolicy: "owner_id"` or `owned(...)`
instead — both deny anonymous. What boot refuses is any rule that hands two
callers holding the same claims the same rows, whichever way it is spelled.

- **`schema`** is your Zod object — the single source the type faces and the DDL
  both derive from. Stored optional top-level columns are present with `null`,
  not absent/undefined. Repo, config and typed HTTP-client reads reflect the
  storage wrapper chain, including optional inside default; write validation
  stays unchanged. Nested JSON optional members remain optional.
- **`features`** turn framework machinery on; §8 is the tour. Row-scoping
  (`scope: true`) additionally needs a scope resolver in your config, so it is
  deferred to §7 — declaring `scope: true` without one makes served `createApp`
  refuse to boot.
- **`http`** exposes routes: `"policy"` (deny-by-default — a write needs the
  perm `product:create`, a read returns only what `rowPolicy` admits),
  `"public"` (the permission gate is open — anonymous may call — a declared
  `rowPolicy` still narrows rows), or omit the verb to not mount it at all. A
  **read** (`list`/`find`) must use the object form and name every wire field in
  `columns` — a short-form `"policy"`/`"public"` alone boot-refuses.
- **A read route returns exactly the columns you name — nothing else.** The
  columns the framework adds for you (`created_at`, `version`, the scope key,
  the sequence number, a rollup, a parent FK) are stored, not served. To put one
  on the wire, name the WHOLE set you want in `columns: [...]`, as `find` does
  above; turning a feature on after that changes your storage, never your API.
  `columns` is required on every exposed `list` and `find` (HTTP or MCP), and
  naming a column that does not exist — or one your `sensitive`/`encrypted`
  declaration hides — stops the boot with a message naming it, rather than
  serving a field that is not there. The agent door has exactly one addition: a
  resource with `versioning` puts `version` on its MCP reads whether or not
  `columns` names it, because the update and delete tools need that precondition
  and MCP has no ETag header to carry it. A resource `list`/`find` `shape` is a
  field-name array that narrows that set further, and boot refuses one that
  drops `version` on a `versioning` resource. For compute/rename, use a separate
  `defineView` with its own `shape` function and `mcp` opt-in; resource
  `mcp.shape` does not accept functions. The predicate surface follows the same
  boundary: HTTP `?where=`/QUERY filters may name only that verb's `columns`;
  MCP list `filter` and `sort` may name only the fields the tool delivers after
  `shape` (including MCP's injected `version` when present). Filtering or
  ordering on an omitted field can disclose its value through membership or
  order, even when the field never appears in a row. Include the field in the
  projection, or make the decision server-side while keeping it off the wire.
  Filter values must also match the field's declared Zod type before SQL; a
  valid ISO string is the JSON face of a `z.date()` field. A framework column
  you name has no Zod declaration, so its value is checked against the column
  type: an ISO string for `created_at`, a number for a numeric sequence or a
  rollup, the parent's id for a parent FK, and `null` where the column allows
  it.
- **`mcp`** curates the agent surface. Only the operations and reads you list
  become tools, each with a `describe` and an optional output `shape` narrowing.
  A **prompt** is the other half of that surface:
  `definePrompt({ name, describe, arguments, render })` publishes a reusable
  prompt template through the same door, registered with `prompts: [...]` on
  your config. `arguments` is a Zod object whose fields accept strings on the
  MCP wire; use an explicit coercion or string-input transform for parsed
  numbers. The catalogue advertises `{name,description?,required?}` descriptors.
  `render` receives the validated Zod arguments and **nothing else** — no `ctx`.
  Returned messages use only user/assistant roles. A prompt is pure by
  construction and cannot smuggle an operation past the capability filter.
- **`rowPolicy`** `(actor) => Where` narrows which rows a `"policy"`-gated read
  returns. A `"policy"`-gated read, **or** an MCP read tool whose HTTP twin is
  not `"public"`, requires one: without it the read returns every row, so
  `createApp` refuses to boot. §7 is the algebra.

### The one read that needs no `rowPolicy`

<!-- @conformance:resource -->

```ts
import { defineResource } from "hazelnut";
import { z } from "zod";

// COUNTER-EXAMPLE — the only shape that may skip rowPolicy: data you deliberately serve to every
// caller, agent, and crawler. "public" states that intent; it does not narrow anything.
export const pressRelease = defineResource({
  name: "press_release",
  schema: z.object({ headline: z.string(), body: z.string() }),
  features: { versioning: false, timestamps: true },
  http: {
    list: { policy: "public", columns: ["id", "headline", "body"] },
    find: { policy: "public", columns: ["id", "headline", "body"] },
  }, // open, unauthenticated, every row — wire named
});
```

Declare `"public"` only when you can name the audience in one sentence and the
answer is "everyone". Omitting `rowPolicy` is allowed on a public read (boot
does not inject one). Keeping a rule still applies it — `"public"` does not drop
`rowPolicy`. When `createApp` refuses a `"policy"` read for want of a narrowing
`rowPolicy`, rewriting that read to `"public"` does silence the refusal — by
widening the leak it was reporting. Write the policy.

For an owned child, keep the parent id server-selected in a parent-bound
operation. `ctx.data` also checks a declared parent `rowPolicy` on child
`create`, `createMany`, and `rectify`; a parent hidden from this actor is
reported as `notFound`. This is a backstop, not a substitute for resolving and
authorizing the parent in the operation. Standalone `ctx.data` `create`,
`createMany`, and `rectify` need a transaction-capable `Db` when that parent
policy is declared, so the parent lock stays held through the write and a
refusal cannot leave a partial correction. Operations and framework worker
contexts already supply their transaction.

### Relations between resources

Three declaration keys, one per kind of link. Each takes a helper that consumes
the **imported target declaration**, so a mistyped target is a compile error
rather than a boot failure.

| Key          | The link                                    | Helpers              |
| ------------ | ------------------------------------------- | -------------------- |
| `references` | a foreign-key column on THIS table          | `ref` · `refById`    |
| `owns`       | children whose rows exist only for this row | `hasMany` · `hasOne` |
| `relates`    | a many-to-many pair                         | `manyToMany`         |

<!-- @conformance:resource -->

```ts
// order.resource.ts
import { defineResource } from "hazelnut";
import { hasMany, manyToMany, ref, refById } from "hazelnut/query";
import { z } from "zod";

export const customer = defineResource({
  features: { versioning: false },
  name: "customer",
  schema: z.object({ email: z.string() }),
});
export const coupon = defineResource({
  features: { versioning: false },
  name: "coupon",
  schema: z.object({ code: z.string() }),
});

// an owned child is an ordinary resource: the parent names the relation, and the FK is minted on the child
export const orderLine = defineResource({
  features: { versioning: false },
  name: "order_line",
  schema: z.object({ sku: z.string(), qty: z.number().int() }),
});

export const order = defineResource({
  features: { versioning: false },
  name: "order",
  schema: z.object({
    total: z.number().int(),
    customerId: z.string(),
    placedBy: z.string(),
  }),
  references: {
    customerId: ref(customer, { onDelete: "restrict" }), // a real FK — the target must be a declared resource
    placedBy: refById("auth.user"), // a by-id target OUTSIDE the model: no FK emitted, no target check
  },
  owns: { lines: hasMany(orderLine) }, // FK on the child, ON DELETE CASCADE
  relates: { coupons: manyToMany(coupon) }, // a junction table, derived from the sorted resource pair
});
```

`onDelete: "cascade"` is a delete-time integrity rule, not a reversible
relationship snapshot. If a soft-deleting parent is restored, only that parent
returns: children swept by its delete remain deleted until you explicitly
restore each one after the parent is live. This prevents an old parent restore
from silently reviving dependents that the application no longer intends to
keep.

If a physical cascade or detachment would change immutable history, the database
rolls the parent delete back. HTTP returns 409 with `conflict`. MCP and
`ctx.data` report `conflict` too. A soft delete can preserve the child history
in place.

Reading them back, once the app is booted:

- **owned children** — `ctx.data.order_line.children(orderId)` returns the child
  rows, each filtered through the child's own read stack. An absent or hidden
  parent returns an empty collection. `{ asOf }` applies the usual temporal
  visibility rules to both parent and child; a tombstoned parent stays hidden.
- **the other side of a `relates`** — `ctx.data.order.related("coupons", id)`
  returns the related ids; the relation key you chose is the accessor name.
- **a `references` target is not auto-joined.** Inside a module, read it with a
  second `ctx.data.<r>.find(...)`; across modules, go through
  `ctx.reads.<dep>.<view>` (§5) — never a hidden join.

Four rules that bite if you guess:

- **Ownership is parent-side only.** Declare `owns: { …: hasMany(child) }` (or
  `hasOne`) on the parent. A retired child-side `parent:` key refuses at boot
  with a rewrite steer naming `owns`. An owned child cannot declare generic
  `http.create`: composition refuses `owns/child-http-create`, because the
  required parent FK is not caller input. Use a custom operation that resolves
  and authorizes its parent server-side, then calls typed
  `ctx.data.<child>.create` with that trusted parent binding. This applies to
  model-only composition, served boot, and test helpers too.
- **`hasOne` instead of `hasMany`** makes it exactly one child, by construction:
  a UNIQUE on the child's parent FK, so a second child row is a duplicate-key
  reject rather than a rule you have to remember.
- **`hasMany(childDecl, { unique: [["sku"]] })`** makes a tuple unique **per
  parent** — the parent FK is prepended for you, so `sku` stays free to repeat
  across other parents.
- **`refById` skips the target check.** It exists for tables outside the model
  (`auth.user` in a database you share), so nothing verifies the name and no FK
  is emitted. Use `ref(decl)` whenever the target is a resource you declare.

## 3. Boot & serve

Three files, three jobs. `hazelnut.config.ts` collects the declarations,
`app.ts` boots the pure model, and `main.ts` serves it.

<!-- @conformance:skip reason=fragment form=multi-file modules=./product.resource.ts -->

```ts
// hazelnut.config.ts — collects the declarations
import { defineConfig } from "hazelnut";
import { product } from "./product.resource.ts";
export const config = defineConfig({ resources: [product], modules: [] });

// app.ts — the PURE model the CLI verbs read (`hazelnut migrate ./app.ts`): no db, no `fetch`.
// Loading it never constructs a database just to read the model.
import { createApp } from "hazelnut";
import { config } from "./hazelnut.config.ts";
export const app = createApp(config);

// main.ts — the SERVED boot. `db` is the one obligatory seam, constructed here by the project:
// DATABASE_URL set → real Postgres; HAZELNUT_DEV=1 → embedded PGlite; neither → refuse to serve.
import { applySchema, createApp, pgliteDb, postgresDb } from "hazelnut";
import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";
import { config } from "./hazelnut.config.ts";

const url = Deno.env.get("DATABASE_URL");
if (!url && Deno.env.get("HAZELNUT_DEV") !== "1") {
  console.error(
    "refusing to serve: DATABASE_URL is unset. Set DATABASE_URL to serve against Postgres, or set HAZELNUT_DEV=1 to boot the throwaway embedded PGlite (development only — every write is lost on exit).",
  );
  Deno.exit(1);
}
const db = url ? postgresDb(postgres(url)) : pgliteDb(new PGlite());
// `relay: "in-process"` drains the outbox from THIS serve process (subscribers / workers / read-models fire with no
// separate relay process); `scheduler: "in-process"` binds the feature TTL sweeps and `expiry` purge to Deno.cron
// (run with `--unstable-cron`). This is the single-process shape the scaffolder emits — omit `scheduler` and the
// serve boot REFUSES (the framework TTL sweeps over `_idempotency`/`_outbox`/`_processed`/`_rate_limit` never run); omit `relay` while async is declared and the boot REFUSES
// (the outbox never drains).
export const app = createApp(config, {
  db,
  relay: "in-process",
  scheduler: "in-process",
}); // a boot seam ⇒ `app.fetch` is present (served shape)
if (!url) await applySchema(db, app); // dev only: derive the DDL on boot. Production schema lands via `hazelnut migrate`, never on boot.
Deno.serve(app.fetch);
```

`createApp(config, boot)` returns an `App` whose `.fetch` is the HTTP handler,
so `Deno.serve(app.fetch)` is the whole server. `deno task dev` runs `main.ts`
with `--watch`, and sets `HAZELNUT_DEV=1` for you — the zero-infra loop is
unchanged. Ask for the embedded database and you get it; lose `DATABASE_URL` in
a Dockerfile and you get a refusal, not a throwaway in-memory database serving
production traffic.

Built-in `pgliteDb` and `postgresDb` roots already identify their transaction
role. A custom adapter supplying a root transaction opener must wrap it with
`adaptTransactor(root)` before Hazelnut uses it as a root; a plain `Db` can
still be used for operations that do not require a root. When integrating an
externally owned transaction, call and await `withTransactionDb(rawTx, fn)`
inside the driver's transaction callback and use the supplied handle throughout
`fn`. A forwarded root `transaction` method on the callback does not make that
callback a root. Operations which need a recoverable write boundary also need
the driver's savepoint on the callback handle.

Framework-owned transactions inherit the database or role isolation default.
Pass `{ isolationLevel: "read committed" }`, `"repeatable read"`, or
`"serializable"` as the second argument of `transaction` to choose a level. A
custom root wrapped with `adaptTransactor` must call its transaction callback
before running any SQL on that transaction, so the framework can set isolation
first. An externally owned transaction bound through `withTransactionDb` keeps
its caller-selected isolation.

Managed callbacks expose `Db` ports, not adapter-specific extensions or the
adapter's prototype. If an adapter reuses the same raw callback handle, it must
serialize overlapping callbacks or supply independently bound handles; overlap
on that raw handle is refused. A vector scan inside a managed callback also
requires its native savepoint. The scan refuses without one and restores prior
transaction-local scan settings on success.

For SQL instrumentation on a custom root, `adaptTransactor` accepts optional
`query`, `exec` and `queryArrays` interceptors. Each receives a guarded `next`
and the SQL arguments for the current transaction callback; `next` cannot be
used after the interceptor returns. Savepoints do not automatically inherit
these interceptors. An adapter must not replace SQL ports on an already managed
callback before passing it to the root adapter: that callback is refused rather
than silently bypassing its instrumentation.

**Config and secrets** land in `defineConfig`, and env is read at **your**
config site. The framework reads no branded variable of its own beyond the ones
in [Deploying](./DEPLOY.md). A missing value is a loud boot refusal.

At composition, root configuration and its closed value cards reject unknown own
string or symbol keys, even when non-enumerable. Correct or remove an
unsupported key rather than hiding it. Known hidden or inherited properties
remain valid, and config getters are read once; unknown-key accessors are not
called. Provider implementations, callbacks and user-chosen registry names are
not recursively inspected. `defineModule` checks its input before normalizing
dependencies; view, version and upcaster declarations also reject unknown own
keys. The same refusals apply to test helpers that compose or boot an app.

**Middleware is fetch-wrapping.** There is no middleware hook, because
`app.fetch` is a plain function — wrap it with whatever your deployment needs
that the framework does not ship:

<!-- @conformance:skip reason=fragment form=local-context context=app,yourMetricsSink -->

```ts
Deno.serve(async (req) => {
  const started = performance.now();
  const res = await app.fetch(req);
  yourMetricsSink(req.method, res.status, performance.now() - started);
  return res;
});
```

Reach for that when the thing you need is genuinely yours. **Cross-origin access
is not**: it is declared, not wrapped — `http: { cors: { origins: [...] } }` on
`defineConfig`. The card answers the preflight at the boundary, echoes the
calling origin (never the allowlist), and refuses at boot a value that cannot
mean what it says: `origins: ["*"]` with `credentials: true` is a browser
dropping the credentials, so it is `cors/wildcard-credentials` rather than a
silent narrowing. Declare no card and the app sends no CORS headers, which is
the answer a browser already enforces. Its `methods` override the mounted-route
method set answered on preflight; `headers` override the permitted request
headers (not response headers). Their defaults are the mounted methods and
`content-type`, `authorization`, `if-match`, `if-none-match`, `idempotency-key`,
`hazelnut-version`, `mcp-method`, `mcp-name` and `mcp-protocol-version`
respectively.

For an ordinary response to a permitted `Origin`, the browser can read the fixed
`Access-Control-Expose-Headers` family below. This is separate from the
request-header allowlist; there is no `exposeHeaders` setting. Preflight
responses, requests without `Origin`, and denied origins do not get that
exposure header. A named allowlist still sets `Vary: Origin` on those answers,
including a request that sent no `Origin`, so a cache cannot reuse one caller's
CORS headers for another. A denied-origin ordinary request can still execute:
CORS controls browser access to the response, not authentication.

What stops another site from making a signed-in browser change your data is the
write doors' JSON wall. A `POST` to a create or operation route is refused with
`400 validation` when it carries any Content-Type other than `application/json`
— every HTML form does — even with an empty body, and when it arrives cross-site
(`Sec-Fetch-Site: cross-site`) with no body, no Content-Type and no
`Authorization` header. A caller that sends no body from your own origin, from a
server, or with a bearer token is unaffected. An operation route also refuses a
JSON body that is not an object (`null`, a number, an array) instead of running
the operation on the path id alone.

<!-- cors-exposed-headers:begin -->

`ETag`, `Hazelnut-Trace-Id`, `Hazelnut-Version-Resolved`,
`Hazelnut-Next-Cursor`, `Hazelnut-Has-More`, `Hazelnut-Next-Offset`,
`Mcp-Session-Id`, `Mcp-List-Changed`, `RateLimit-Limit`, `RateLimit-Remaining`,
`RateLimit-Reset`, `Retry-After`, `Deprecation`, `Sunset`, `Link`, `Allow`.

<!-- cors-exposed-headers:end -->

The default preflight also admits `traceparent` for validated trace propagation.
A 405 response exposes `Allow`, so a browser client can read the methods that
path supports. Neither header grants authorization.

### App runtime cards

These settings belong on `defineConfig` / `createApp`, not on a resource's route
card. Omission and explicit opt-out are different decisions.

<!-- app-runtime-cards:begin -->

| Setting                        | Default / effect                                                                                                                                                                                                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `http.maxBodyBytes`            | 1 MiB request-body cap; a positive byte count replaces it, `false` explicitly uncaps it. Over-cap requests return 413. The separate JSON nesting wall remains.                                                                                                                                              |
| `http.requestTimeoutMs`        | No request deadline by default; a positive millisecond budget includes body reading, starts before authentication, aborts `ctx.signal`, and returns 504 when exceeded. The body cap still returns 413 if reached first.                                                                                     |
| `http.defaultApiVersion`       | Optional synchronous `({ actor, scope }) => pin` resolver for authenticated callers. Return a declared pin or `undefined` for current. The request's `Hazelnut-Version` header takes precedence. The server echoes the selected version on `Hazelnut-Version-Resolved`.                                     |
| `http.cors`                    | Absent means no CORS headers. Declare `origins` as browser Origins (`scheme://host[:port]`, lowercase, no path, trailing slash or default port) or `["*"]`; any other entry is refused at boot; `credentials` defaults to `false`. `methods` and `headers` override the preflight defaults described above. |
| `mcp.allowedOrigins`           | Required when an MCP surface is served; an array of browser Origins (the form `http.cors` takes) restricts browser origins, `"*"` is refused, and `null` explicitly opens this check. It is not authentication.                                                                                             |
| `mcp.gate`                     | Required when an MCP tool catalogue is served; a permission restricts the transport door, `null` explicitly opens it. Per-tool policy still applies.                                                                                                                                                        |
| `mcp.instructions`             | Optional business-context text prepended to MCP `initialize` instructions. Framework safety guidance and the caller-visible tool list follow it. A supplied boot `mcpInstructions` overrides this text.                                                                                                     |
| `mcp.runtime`                  | Absent means no runtime observation resources. `{ gate: "<perm>" }` opts into the read-only relay/DLQ metadata resources.                                                                                                                                                                                   |
| `version.gate`                 | The required permission on an opted-in `/version` route; omission of the whole `version` card leaves the route unmounted.                                                                                                                                                                                   |
| `version.appVersion`           | Optional app release string returned alongside `frameworkVersion` by the gated `/version` route. It does not change the framework pin.                                                                                                                                                                      |
| `taskResults.storageThreshold` | 256 KiB of serialized result JSON; with storage bound, a larger successful task result is offloaded and poll returns `resultUrl`, not `result`. Without storage, it stays inline at any size. A non-negative integer byte count replaces the threshold.                                                     |
| `runtimeAsserts.exclude`       | No exclusions by default; names monitor-tick assertion IDs to suppress. It does not disable structural verification.                                                                                                                                                                                        |
| `runtimeAsserts.vectorScanCap` | At most 1000 rows per vector-staleness scan by default; replaces that monitor scan bound, not a query-page limit.                                                                                                                                                                                           |

<!-- app-runtime-cards:end -->

<!-- request-timeout-effects:begin -->

A `504` from `http.requestTimeoutMs` does not prove a write rolled back: work
already underway may still finish after the response. For a custom write
declared `idempotent: true`, retry the same logical call with the same
`Idempotency-Key`. A timed-out local file PUT can also complete after its `504`.
If the grant is still valid, authorization and the current file key still match,
and the object exists, retrying the conditional PUT returns `409`. An in-flight
local upload can already appear to exist with a partial size or incomplete
metadata, and an authorized download can return partial bytes. An early absence
can also change; neither observation alone proves that the upload has finished.

<!-- request-timeout-effects:end -->

`ctx.signal` follows disconnects reported by the serving runtime and any
configured request deadline. A closed HTTP connection may go unreported by the
app's server. Set `http.requestTimeoutMs` for a request deadline independent of
disconnect detection. On supported native PostgreSQL write transactions, an
abort can also cancel an in-flight SQL statement without terminating the pooled
connection. For a write operation, the in-transaction handler's signal also
aborts if the transaction fails, including a detected database-session loss.
External work must honor the signal. Use its own deadline and idempotency to
account for completed effects or a provider that continues after cancellation.

Every app gate (`openapi.gate`, `version.gate`, `mcp.gate`, `mcp.runtime.gate`)
must resolve to the app's permission vocabulary. A typo is `authz/gate-resolves`
at boot, not a permanent 403 for every caller. Use an already-derived key or
declare the missing vocabulary with `perms:
definePerms(...)`; declaring a key
does not grant it to an actor.

An explicit HTTP or MCP origin allowlist must not contain the literal `"null"`.
Browsers serialize every opaque origin (for example, a sandboxed document) to
that same value, so it cannot identify one trusted origin; construction refuses
with `origin/opaque-allowlist`. This is different from
`mcp.allowedOrigins:
null`, the deliberate open-door declaration.

**`createRouter` is the raw assembly path.** It is off the barrel —
`import { createRouter } from "hazelnut/runtime/serve.ts"` — and it
hand-assembles the serve config. It refuses the same model-guard ids `createApp`
does (a missing `kms` or `storage` is a boot refusal, not a first-request
surprise). `scope/resolver-required` stays on `createApp`, because that guard
needs `resolveCtx`. MCP posture is asked at every served entry: a served
`createApp`, `launch` and `createRouter` each refuse an undeclared gate
(`mcp/gate-declared`) and an undeclared Origin list (`mcp/origin-declared`). A
raw `createRouter` enforces the app's declared `mcp.gate` and
`mcp.allowedOrigins` unless its serve config names its own. Those two refusals,
the per-identity tool filter they are often mistaken for, and destructive-tool
host hints are worked through end to end in [The agent door](./agent-door.md):

<!-- @boot-guards -->

| Guard                             | Without it                                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `encrypted/key-source`            | boot refuses — an unkeyed encrypted field cannot seal or read                                            |
| `encrypted/equality-macs`         | boot refuses — an equality blind index needs a KMS that derives its MACs                                 |
| `tamper/key-source`               | boot refuses — the chain needs an HMAC-capable KMS, not merely envelope wrap/unwrap                      |
| `file/storage-required`           | boot refuses — `file()` has no default driver                                                            |
| `vector/embed-required`           | boot refuses — a vector field cannot write or search                                                     |
| `audit/sensitive-declared`        | boot refuses — an audited resource with no `sensitive` would write PII to `_audit` in the clear          |
| `scope/resolver-required`         | a `scope: true` resource stops isolating                                                                 |
| `scope/resolver-constant`         | a resolver that answers every request with one value partitions nothing                                  |
| `scope/resolver-header-spoofable` | a resolver that lets a caller-controlled header choose the tenant partition                              |
| `scope/resolver-url-spoofable`    | a resolver that lets caller-controlled pathname or query parameters choose the tenant partition          |
| `policy/read-protected`           | a `"policy"` read with no `rowPolicy` serves every row                                                   |
| `readmodel/rowpolicy-required`    | a projection of a policy-narrowed source, or one an exposed op reaches, serves rows the source withholds |
| `policy/write-protected`          | one per-resource grant lets a caller rewrite every row                                                   |
| `op/decisions-written`            | an operation runs unauthorized, or twice on a retry                                                      |
| `owns/child-http-create`          | an owned child's generic HTTP create cannot supply its framework-owned parent FK                         |
| `sensitive/not-searchable`        | a full-text match probes a `sensitive` field's hidden words                                              |
| `encrypted/not-searchable`        | full-text search runs over ciphertext and finds nothing                                                  |
| `searchable/projected`            | QUERY `search` matches a column the response withholds, word by word                                     |
| `versioning/decision-written`     | two callers update one row and the second erases the first                                               |

Each name is one `createApp` prints when it refuses. `createRouter` prints the
model-guard ids; `scope/resolver-required`, `scope/resolver-constant`,
`scope/resolver-header-spoofable`, `scope/resolver-url-spoofable` and
`readmodel/rowpolicy-required` need the resolver or the composed model and stay
on `createApp`.

**This table is the fail-closed guards, not the whole refusal vocabulary.**
`createApp` also refuses well over a hundred declaration defects — an unknown
key, a dangling reference, a rollup over a column that cannot be summed. Every
one of them prints its own `family/thing-like-this` id as the first token of the
message, and the message names the declaration and the repair; the
[refusals page](./refusals.md) lists them all with the text each prints. Two
refusals carry no id and say so in plain words instead — running on Deno 1.x,
and handing `createRouter` a non-`Transactor` database while exposing writes.

Reach for it only to embed Hazelnut's routes inside a Hono app you assemble
yourself.

### Calling the API from TypeScript

**`hazelnutClient(config, url)`** is the fifth face: a typed fetch client
derived from the same config the server boots from. Pass the live config value
(not only `typeof config`) so a resource `path` reaches the wire the same way
the server does. No code generation, no schema download — one member per
resource, verbs filtered to the `http:`-exposed set, so calling a route you
never mounted does not compile. It and the other projected faces come from
`hazelnut/faces`:

When a locally declared API version can project a resource, its CRUD read
results include an unknown record shape: narrow fields at runtime before using
them. Create and update inputs also accept declared version upcast inputs. The
client config must match the server's version declarations; the client does not
validate responses against a remotely deployed schema. OpenAPI uses an open
object for affected read responses and, when a version declares an upcast, write
inputs. It does not specify the individual version fields; the selected version
can impose stricter application-defined requirements.

<!-- @conformance:ts imports=deriveOpenApi,hazelnutClient -->

```ts
import { deriveOpenApi, hazelnutClient } from "hazelnut/faces";
```

If another module has an internal resource with the same name, the client uses
the HTTP-exposed resource's path, verbs and types, regardless of module order. A
resource with no HTTP routes has no callable client verbs. Request construction
and transport failures return an `internal` Result, including a synchronous
throw from an injected `fetchFn`; they do not reject the call's promise. A
malformed config can still throw when you construct the client.

Client reflection (`then`, `toJSON`, symbols, undeclared members) does not
fetch. Constructor headers cannot smuggle `If-Match`, `If-None-Match` or
`Idempotency-Key` into another call: their matching per-call options supply
those tokens. `expectedVersion` may be the numeric version or the `ETag` header
value; the client sends one quoted token either way. Safe error results retain
status/trace/rate-limit and retry hints; see the
[client contract](./door-map.md#typed-client-reflection-and-retry-hints).

<!-- @conformance:ts imports=Actor,all,shared,can,createApp,defineConfig,defineResource,deriveOpenApi,hazelnutClient,none,unsafeRowPolicy -->

```ts
const product = defineResource({
  features: { versioning: false },
  name: "product",
  schema: z.object({ name: z.string(), seats: z.number().int() }),
  rowPolicy: unsafeRowPolicy((actor: Actor | null) =>
    can(actor, "product:list") ? shared() : none()
  ),
  http: {
    list: { policy: "policy", columns: ["id", "name", "seats"] },
    find: { policy: "policy", columns: ["id", "name", "seats"] },
    create: "policy",
  },
});
export const config = defineConfig({ resources: [product], modules: [] });

const api = hazelnutClient(config, "https://api.example.com", {
  headers: { authorization: "Bearer …" },
});

const listed = await api.product.list({ where: { name: "Widget" }, limit: 20 });
if (!listed.ok) {
  throw new Error(`${listed.error.kind}: ${listed.error.message}`);
}
const seats: number = listed.value[0]!.seats; // inferred from the list wire projection (`columns`), not the full Zod schema

// the OpenAPI 3.2 document, off the same declarations
const doc = deriveOpenApi(createApp(config), {
  title: "Catalog API",
  version: "1.2.0",
});
await Deno.writeTextFile("openapi.json", JSON.stringify(doc, null, 2));
```

For a resource declared with `features: { versioning: true }`, the typed client
requires `{ expectedVersion }` on its exposed `update` and `delete` calls. Read
the `ETag` with `find(id, { withEtag: true })` and pass that value back;
omitting it is a TypeScript error, matching the served API's `428` precondition
refusal for an untyped caller. A `create` or `update` answers the version it
just wrote — as the response `ETag` on the wire, and as `etag` on the typed
client's result — so consecutive writes need no read between them.

### CAS failures across faces

The same compare-and-set miss stays visible in the native error shape of every
door; it is never collapsed into a generic `conflict`:

| Door                                     | Missing precondition                                 | Version no longer current        |
| ---------------------------------------- | ---------------------------------------------------- | -------------------------------- |
| `ctx.data.<resource>.update` / `.delete` | a `validation` refusal                               | `err("stale", …)`                |
| HTTP `PATCH` / `DELETE`                  | absent or invalid `If-Match` → `428`                 | `409` with `error.kind: "stale"` |
| MCP update / delete tool                 | required `version` missing → `validation` tool error | `stale` tool error               |

These stale outcomes apply only while the row remains visible. A missing,
hidden, deleted or expired target is `notFound`/404 on every door. The HTTP 428
body retains kind `validation` and code `version/precondition-required`.

`stale` is retryable only after reading the current row and using its new
version; a client must not repeat the old token. A `409 conflict` is a distinct,
deterministic rule failure such as a unique constraint or a frozen field.

A global singleton can be deleted and recreated at the same ID. With
`versioning: true`, its token therefore contains both the row's `version` and
`cas_incarnation`. Pass
`{ version: row.version, incarnation: row.cas_incarnation }` to `ctx.data` or
`ctx.config.replace`; the HTTP client passes the complete ETag as
`expectedVersion`; MCP update/delete take `version` and `cas_incarnation`. An
old numeric revision is no longer sufficient. Scoped singletons keep their
ordinary numeric token. For a versioned global singleton with transitions, add
`cas_incarnation: z.string()` to the typed `<module>.<resource>.transitioned`
event schema: the transition returns and emits the incarnation with its version.
For a missing versioned global singleton, call `getOrSeedConfig()` first and use
its token; a token from a deleted singleton cannot authorize a first replace.

### By-ID bulk writes

`createMany`, `updateMany`, and `deleteMany` refuse more than 1000 rows with
`validation`. Chunk a larger job; this write bound is unrelated to read pages. A
batch under a rolled-up parent serializes on at most 64 lock buckets whatever
number of parents it touches, reducing pressure on Postgres's lock table.
Unrelated edges can serialize on the same bucket. If the database does run out
of a shared resource, the write answers `timeout` (HTTP 504): retry it.

`hazelnutClient` offers `createMany` and `updateMany` for the corresponding HTTP
collection doors. On an idempotency-enabled resource, pass the same
`idempotencyKey` and `mode` with the same input after a lost response. Atomic
mode replays the whole batch; continue mode rechecks each completed row and does
not repeat its committed write. Failed items can be retried. A task or worker's
runtime context uses `ctx.data.<resource>.createMany`, `.updateMany`, or
`.deleteMany`; the typed `defineOp` repository face does not carry these
methods. Queue the batch from an operation if needed. An external caller sends a
JSON array to collection `POST` or `PATCH`; there is no collection DELETE. MCP
has no automatic bulk tools. For versioned bulk update (and ctx-only bulk
delete), **every item** carries its own `expectedVersion`. On `ctx.data`, that
token is a **number** (the `version` column you just read). On HTTP collection
`PATCH`, the body also accepts a digit string (e.g. `"1"`) or a find ETag. A
global versioned singleton instead uses the `{version, incarnation}` pair in a
context batch, or its full ETag or pair in an HTTP batch. A find ETag with a
representation hash is compared to the complete current selected projection
under the row lock; use the same API version pin as the read. Numeric tokens
compare only the row revision. An omitted item token refuses the request with
`428`; a malformed or impossible token is `400 validation`; and a stale item is
reported as `stale` in a `continue` result (or rolls back the default atomic
batch). The batch is bounded, runs each row through the ordinary write path, and
is not a set-based `updateWhere` substitute. `succeeded` names the IDs actually
written. For a runtime by-ID batch, each item's ID is read once when first
needed and used for the write and its result.

A declared unique conflict carries optional `error.clause`, for example
`"ticket.unique(reference)"`, across ctx, HTTP, MCP and the typed client. It
names only the current resource's declared tuple. Unknown or unrelated database
constraints have no hint, and rejected values and winner ids are withheld. A
single-object HTTP write retains its legacy top-level `clause` too. The MCP tool
result exposes the safe error at `_meta["hazelnut/error"]`; its second text
block also encodes `{error: ...}` for a content-only host. The legacy first
explanation and top-level hints remain. Check `isError: true`; errors do not
carry a successful `structuredContent` value. The single-object and atomic-array
conflict status is 409. A `?mode=continue` array stays HTTP 200 and puts each
failure in `failed[].error`; check that array even when every row failed. Those
errors use the same redaction as a single write: a missing or stale row has an
empty message, and an internal failure is the fixed sentence.

Bulk write records include `bulk.mode`, `bulk.total`, `bulk.succeeded`,
`bulk.failed` and `bulk.partial`. Any failed item makes the recorded outcome
`err`; committed survivors are still `committed`. An all-failed continue batch
and an atomic abort are `rolled-back`. Atomic failed counts include every
uncommitted row in the batch, rather than claiming every row was attempted.
Known unique conflicts identify `responsible.ref.clause` as a declaration;
unknown constraints retain an unknown attribution.

### Set-based by-filter writes

Use a task or worker's runtime `ctx.data.<resource>.updateWhere(filter, patch)`
or `.deleteWhere(filter)` only when one statement can preserve that resource's
guarantees. These are not methods of the typed `defineOp` repository face. Queue
the batch from an operation if needed. The same scope, row policy and live-read
filters still narrow the rows; success returns `ok({ affected })`, not per-row
outcomes. The refusal happens when the method is called, not when the app boots.

| Declared guarantee                                                                                                                            | Which set-based call is refused                                                          | Use instead                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Versioning, tamper-evident hashing, encryption, audit/onRow, owned or fed rollups, vector re-embedding, read-model sinks, or password hashing | Both `updateWhere` and `deleteWhere`                                                     | Bounded by-ID `updateMany` / `deleteMany` through the ordinary per-row path                                                           |
| Whole-resource immutability                                                                                                                   | Both `updateWhere` and `deleteWhere`                                                     | Append a new row; use `rectify` only when the resource declares `rectifiable`. Ordinary update/delete is still forbidden.             |
| A `file()` column named in the patch                                                                                                          | That `updateWhere` patch; other columns are not blocked merely because this field exists | `updateMany` through the ordinary file-minting path                                                                                   |
| A field-level immutable column named in the patch                                                                                             | That `updateWhere` patch; other columns are not blocked merely because this field exists | Do not reset the field with `updateMany`; it preserves field immutability too. A declared rectification can append a corrected image. |
| `status` named in the patch on a transitions resource                                                                                         | That `updateWhere` patch                                                                 | A named operation calling `ctx.transition`                                                                                            |
| An owned-child parent reference to a soft-deleting or expiring parent named in the patch                                                      | That specialized re-parenting patch                                                      | `updateMany`                                                                                                                          |
| A tree's `parent_id` named in the patch                                                                                                       | That `updateWhere` patch                                                                 | `move`                                                                                                                                |
| A tree resource, or reverse `onDelete` work                                                                                                   | `deleteWhere`                                                                            | `deleteMany`                                                                                                                          |
| Native foreign-key maintenance, or a delete that must enqueue projection, vector, file, or rollup work                                        | `deleteWhere`                                                                            | `deleteMany`                                                                                                                          |
| Owned descendants                                                                                                                             | `deleteWhere`                                                                            | `deleteMany`, so each descendant receives its lifecycle, rollup and projection work                                                   |
| A named sequence partition field named in the patch                                                                                           | That `updateWhere` patch                                                                 | Keep the original partition; by-ID updates preserve its frozen identity too                                                           |

These feature refusals return `err("validation", ...)` naming the guarantee;
check the Result rather than treating a queued request as a completed write. Do
not disable a feature to make the bulk method available. The by-ID alternatives
preserve the same guarantees; they are not bypasses. Ordinary immutability and
transition restrictions still apply.

An ordinary declared reference to a soft-deleting parent is different: its
single statement locks and checks the parent. A missing, tombstoned or expired
target returns `affected: 0`, not a newly attached child. Scope, soft deletion,
timestamps, search-generated columns and read-side filters do not by themselves
forbid set-based writes. A file column alone does not forbid deleting rows: hard
deletion still queues its object cleanup. A tree still cannot re-parent through
an arbitrary raw patch; use `move`.

For a custom write declared `idempotent: true`, the typed client also accepts a
trailing `{ idempotencyKey }` — second after a collection-op input, third after
an instance-op id and input. Mint it before the first attempt and reuse it only
after a transient failure; the replay returns the first Result instead of
running the handler again. For an opted-in CRUD write, the typed client accepts
`idempotencyKey` in its per-call options and sends it as `Idempotency-Key`. A
CRUD door with replay disabled refuses that header with `400 validation`. Custom
operations also never take `{ expectedVersion }`: their handler's concurrency
rule, if one is needed, is explicit business input rather than a CRUD `If-Match`
precondition. The typed face excludes that option and the client refuses an
unsafe JavaScript/cast call before it sends a POST.

### The framework-only CAS exceptions

An application never opts out of a `versioning` precondition. `NO_CAS` is the
framework's named internal exception, not an application or HTTP/MCP argument:
passing no version to a caller-facing write is refused. Its complete, guarded
roster is deliberately small: a cascade delete after the parent write has won; a
relationship or tree `set-null` integrity sweep; the expiry reaper, whose TTL
predicate selects the row; and a full replace of a **non-versioning** singleton.
The versioning singleton path still requires the caller's version. These are
framework-owned writes with no caller-held version, never a way to make a user
write last-write-wins.

The client speaks `Result`, not exceptions: a 4xx/5xx comes back as
`{ ok: false, error: { kind, message } }` with the same `err.kind` vocabulary a
handler returns, and a transport failure collapses to `internal`. The envelope
covers your DECLARED routes; a request to a path nothing serves is a bare
framework 404, not `{ error: { kind: "notFound" } }`.

**`message` is empty on purpose for some kinds, and the framework enforces it.**
`notFound`, `stale` and `timeout` reach the wire with an empty `message` on
every door — including the one your own handler returns. A `notFound` that said
why would tell a caller whether a row they cannot see exists, and it tells them
nothing else: they supplied the id they asked about. Branch on `kind`; never
parse `message`. The typed client still fills a blank wire `message` with
`HTTP <status>` so a Result never carries `""`.

`forbidden` still carries whatever wrote it, because the useful denials are not
oracles — a budget ceiling naming the cap you configured, a deliberately vague
`invalid credentials`. In an op you write, that one is yours to get right: keep
a `forbidden` message free of anything a row policy is hiding. To drive a booted
app in-process with no socket, inject `fetchFn` — it carries the **global
`fetch` signature**, so wrap the handler rather than passing it bare:
`fetchFn: (input, init) => Promise.resolve(app.fetch(new Request(input, init)))`.

`deriveOpenApi` builds the document on demand. To serve it instead, opt in with
`defineConfig({ openapi: { public: true } })` — or `{ gate: "<perm>" }` to keep
the contract behind a permission. A gated document answers
`Cache-Control: private, no-store` and `Vary: Authorization` on both the
document and the 403, so a shared cache cannot skip the permission. A public
document is the same for every caller and adds no cache directive. Absent,
`/openapi.json` is not mounted. The document describes structural fields and
constraints representable in JSON Schema. Custom object-level Zod refinements
remain runtime checks; an optional body in the document does not promise that
those checks accept an empty object. Instance-operation bodies omit the
authoritative URL id, whose declared constraints appear on the path parameter.
Storage-read components describe nullable columns, not the unchanged write-input
schema.

### Trace a route to its declaration

Look up the method and path in `deriveOpenApi(app)` or the served OpenAPI
document. Compare the input and success response there with the resource's
`http` entry and custom `operations` card. For a served failure, correlate the
`Hazelnut-Trace-Id` with the provenance record to identify the actual
`op.module`, `op.resource` and `op.op` when the handler was reached.

Follow the route's admission mode to the app's auth resolvers and the resource
or operation policy. For row visibility, read `rowPolicy`, scope and lifecycle
features alongside any filters the handler passes to `ctx.data`. For a named SQL
query, read its explicit predicates. Check expected constraints against the
resource declaration and reviewed migration SQL. `deno task migrate check`
compares the declared schema with the target database. Run it against the
environment that served the request.

## 4. The database

Resource reads keep Hazelnut's `Where` algebra. SQL-composition metadata is
derived in memory from your resource declarations, and Drizzle constructs SQL
internally; you do not author another ORM schema or receive a Drizzle client.
Execution stays on the supplied `Db` handle, including its transaction and row
locks. Existing driver values, encrypted equality preparation and post-read
decryption stay on their existing boundaries. Raw SQL remains the explicit
`queries/` seam below: this compiler does not rewrite it or add row policies to
it.

Hazelnut owns the schema; you never hand-write DDL. The **`generate`** and
**`rename`** subcommands spawn drizzle-kit to diff the derived schema against
the committed migration history and land a migration in `drizzle/`. `apply`
replays those files, or pushes the derived schema when `drizzle/` is empty:

| Command                                                                       | What it does                                                                                               |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `hazelnut migrate <app> generate`                                             | author the migration files offline                                                                         |
| `hazelnut migrate <app> check`                                                | live schema vs declarations — needs `DATABASE_URL`; read-only, no prod confirm                             |
| `hazelnut migrate <app> drift`                                                | offline: is the committed migration stale against the declarations?                                        |
| `hazelnut migrate <app> audit`                                                | offline: lint the committed SQL (safe-DDL, destructive, immutable) — read-only                             |
| `hazelnut migrate <app> rename --table <table> --from <column> --to <column>` | author a classified column rename (never guessed)                                                          |
| `hazelnut migrate <app> preview`                                              | selected apply SQL from history/`--out`, then declaration drift separately; executes nothing               |
| `hazelnut migrate <app> status`                                               | fork orientation and live-schema drift (needs `DATABASE_URL`)                                              |
| `hazelnut migrate <app> apply`                                                | replay committed SQL, or push the derived schema when `drizzle/` is empty (production-guarded — see below) |
| `hazelnut migrate <app> rebase`                                               | detect a fork in the committed migration history and print the fix                                         |
| `hazelnut migrate <app> reset`                                                | drop and rebuild; development only, refused outright on a prod-equivalent target                           |

Applying against production is guarded: a named `--env`, or an ambient
`DATABASE_URL` with no `.env` file, is prod-equivalent, and the real gate is
capability separation — you hold the matching file — plus an interactive
confirmation. There is no signing token. See [migrate](./cli/migrate.md).

A dropped column or table is blocked until `--allow-destructive` — it is not
stubbed. A drop and an add on the same table is an ambiguous rename. `generate`
exits 2 before writing a migration: drizzle-kit cannot tell a rename from a drop
plus an add, and this verb does not accept `--hints`. A `.data.ts` shell is
written only after that SQL already exists and the classifier pairs a drop with
an add. Add the new column nullable, backfill, then drop the old column in a
later migration, or use
`hazelnut migrate <app> rename --table <table> --from <column> --to <column>`.
An in-place type change is `--allow-unsafe-ddl`. Each module gets its own
Postgres schema.

A field's `.default(valueOrThunk)` is an application default. It runs only when
the real write parses an omitted value; composing the app, publishing schemas
and generating migrations never evaluate its getter. Import `dbDefault` from
`hazelnut/schema` when the database also needs a fallback:

<!-- @conformance:ts imports=dbDefault -->

```ts
import { dbDefault } from "hazelnut/schema";

const fields = {
  tier: dbDefault(z.enum(["free", "pro"]).default("free"), "free"),
  acceptedAt: dbDefault(z.date(), { sql: "now()" }),
  reference: dbDefault(z.uuid(), { sql: "gen_random_uuid()" }),
};
```

The marker itself adds no application default: its standalone Zod parser still
requires a value. Resource create inputs can omit the marked key, and the write
resolves it before validation, hashing and other features. SQL expressions add a
write-time resolution query. `now()` is stable within the transaction; UUIDs are
allocated per row and resolved again inside a retried transaction. For a bulk
row that needs SQL materialization, validation runs in its write transaction;
`continue` mode records that row's validation failure and can commit the other
rows. Supplied values win. When both defaults exist, omitted framework input
uses the application default and raw SQL omission uses the DB fallback; the two
values may deliberately differ. Keep callbacks pure: a DB rollback cannot undo
their external effects or promise one invocation across retries.

Config singleton seed and full replace are actual writes too. Each required seed
field needs an application or explicit DB default, while optional fields may
remain absent. Full replace resets omitted fields to their declared defaults
once and keeps the existing version/CAS rules. PATCH validates sent keys only;
omitting a sibling must not invoke its application default or reset its value.

String values are always text: `dbDefault(z.string(), "now()")` stores that
literal as the SQL fallback. The expression object accepts only the shown
allowlisted expressions and compatible Date/timestamptz or UUID schemas. Move
legacy `.default("now()")` / `.default("gen_random_uuid()")` sentinels onto
those real value schemas; do not leave SQL text as a fake Zod default. Explicit
DB defaults on password or encrypted fields refuse; application defaults can
still supply their logical values before hashing or encryption. Marked opaque
input transforms also refuse when their input cannot be materialized safely. An
omitted DB-only SQL default with `authnFirst:false` must be supplied or given an
application default if preserving validation-before-authentication prevents
transactional resolution.

For an upgrade, annotate deliberate static DB fallbacks **before** running
`generate`. Without the marker an old `.default("free")` no longer declares a DB
`DEFAULT`, and the forward migration drops that fallback. Review raw SQL and
external writers that omit the column; they may fail afterwards. A frozen
historical UUID/time default needs a reviewed forward removal or an explicit
server expression. Existing rows are not repaired and applied migration files
and snapshot hashes must remain intact. Run generate, apply and drift checks;
`applySchema` alone does not remove a live old default. New required columns
without DB defaults need an explicit historical backfill. Framework-owned IDs,
timestamps and lifecycle defaults retain their existing DDL.

### Paging a large read {#list-page}

A declaration-backed `defineView({ query: readQuery(...) })` is a bounded
report: its plan chooses a static limit and offset, capped at 100 result rows.
HTTP and the typed view client return a bare array; a full array does not prove
the report is complete. MCP adds `hasMore`, but accepts only the plan's declared
filter input and supplies no cursor or next-page offset. Refine an authored
filter or use the resource's paged list when you need to traverse every row.
`hasMore` describes rows beyond the framework cap; an intentionally smaller plan
limit ends that report and does not promise continuation.

Timestamp and on-row actor stamp gates work per half. If you author an
`updated_at` field while only the `created` half is enabled, that field is
ordinary caller input. The verifier warns about the reserved name; it provides
no automatic update stamp. An authored field colliding with an enabled half
refuses composition. Use business names for timestamps you intend callers to
control.

`list` takes `limit`/`offset` and is the right call for a bounded page; a
limited/offset `list` defaults to ascending `id` order. `ctx.data` returns as
many rows as the `limit` you pass; only the HTTP and MCP doors cap a page at
100. An unpaged `list` does not promise row order. For a cursor that stays
stable while rows are being written under you, use `listPage`:

<!-- @conformance:skip reason=fragment form=function-body context=ctx -->

```ts
const r = await ctx.data.order.listPage({ limit: 50 }, { status: "open" });
if (!r.ok) return r;
// r.value.items, r.value.nextCursor — pass that cursor back as { after: … }
```

`ctx.data.listPage` returns the full typed row, so its paging key stays in the
result. Its omitted `limit` is 50; values above 100 cap at 100. A keyset read
never means take-rest. `orderBy` may name any non-nullable sortable column, such
as `["status"]`; `id` is added as the last key, so rows that tie on your columns
still page once each. A timestamp key (`created_at`, `updated_at`, or a declared
timestamp field) orders at the millisecond a JavaScript `Date` keeps, so rows
Postgres stamped within one millisecond tie there and page by `id`. Timestamp
ordering uses an expression; an ordinary index on that timestamp cannot supply
this ordering. A cursor minted by a release that did not add `id` is refused
with `validation`: start again from the first page. On HTTP and MCP read
surfaces, a cursor is returned only when every sort-key value is present
unchanged in the final projection. Include the key or use offset paging when a
response shape hides or transforms it.

`listPage` also returns `hasMore` and, when you have not sent `after`, an
optional `nextOffset`. A generated cursor may be absent when a long sort-key
value would exceed its 8,192-character bound. The rows still succeed. Continue
with `{ limit, orderBy, offset: r.value.nextOffset }`, keeping the original
filter and ordering. An explicit offset, including zero, returns no cursor.
Offset paging can shift when rows are inserted or deleted between requests. If a
page already using `after` cannot provide its next cursor, restart with offset
paging or use a smaller sortable key; no offset is guessed for that keyset
position. Caller-supplied malformed or oversized cursors still refuse.

It returns a `Result`, like every other `ctx.data` verb, so the
`if (!r.ok) return r` shape you already write carries over unchanged. Never
leave a Result-returning ctx call as a stand-alone expression: doing so can
discard a `notFound` or `conflict` while the handler still reports success. The
shipped lint floor catches directly discarded ctx Result calls, including
optional-member/call chains; bind and propagate the Result or branch on `.ok`.
Inside an operation, a single-row write that fails on a constraint runs in its
own savepoint: its `conflict` leaves the operation's transaction usable, so the
handler can read, write again and commit the writes it made before the clash.

### Raw SQL — the `queries/` seam {#queries-seam}

`ctx.data` covers CRUD, filters, ordering, and scope injection. When a read
genuinely cannot be expressed through it — a window function, a recursive CTE, a
hand-tuned join — you write raw SQL, and it lives in exactly one place: a file
under `queries/` (or a top-level `queries.ts`).

A `queries/` file exports the statement **text**, with `$1`, `$2`, … where the
values go. `ctx.query(sql, params)` runs it on the operation's own transaction,
so the read sees the same uncommitted rows the handler just wrote:

<!-- @conformance:ts imports=Ctx -->

```ts
// queries/topSpenders.ts — the seam. Values are placeholders; nothing is spliced into the text.
export const TOP_SPENDERS =
  "SELECT id, rank() OVER (ORDER BY spent DESC) AS r FROM orders WHERE org_id = $1";

// logic/order/report.ts — logic/ names the statement, it never writes SQL.
declare const ctx: Ctx<undefined>;
declare const orgId: string;
const { rows } = await ctx.query<{ id: string; r: number }>(TOP_SPENDERS, [
  orgId,
]);
```

Two things the seam does **not** buy you:

- **It is not an exemption from parameterization.** Never splice a value into
  the statement text — not with `+`, not with a `${...}` template. Values go in
  the array, every time, `queries/` included.
- **It is not the scope/`rowPolicy` stack.** `ctx.data` injects those conjuncts.
  `ctx.query` runs the text you wrote. A `WHERE` you compose yourself
  (`WHERE owner_id = $1`) is not that stack, and verify refuses the read. Use
  `ctx.data` when it can express the query. When it cannot, call
  `buildReadWhere` from `hazelnut/data/repo.ts` (or the resource's own
  rowPolicy) and use the fragment it returns.

- **It does not own the transaction.** The framework commits the operation's
  transaction on `ok` and rolls it back on `err`, so `ctx.query` refuses
  `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE` and `SET TRANSACTION`
  with `query/transaction-control`. A second statement in the same string is
  `query/one-statement`, on `ctx.query` and on `ctx.db.query` / `ctx.db.exec`.
  For a step that may fail and be recovered from, run it inside `ctx.savepoint`:
  a throw rolls back only what the callback did, on Postgres as on PGlite, and
  the operation carries on.

With the bundled database adapters, catching a SQL error outside a savepoint
does not make an aborted transaction usable. Returning `ok` after that catch
still fails the operation and rolls back its writes; the response and runtime
provenance report the failure. The default real `testCtx` follows the same rule.
Use `ctx.savepoint` for a SQL step whose failure you intend to recover from.

<!-- @conformance:ts imports=Ctx -->

```ts
declare const ctx: Ctx<undefined>;
declare const LOOKUP: string;
try {
  await ctx.savepoint((sp) => sp.query(LOOKUP, ["maybe-malformed"]));
} catch {
  // the failed lookup is undone; the rest of the operation still commits
}
```

The callback's `sp.data`, `sp.query`, `sp.emit` and `sp.queue` bind to that
savepoint. An earlier effect called through the outer ctx remains in the outer
transaction; catching the callback failure cannot undo it. Await each savepoint
before using the outer ctx again, and use the callback handle for nested work.
An overlapping parent or sibling effect refuses before SQL with
`transaction/scope-overlap` (`validation`), including a savepoint opened while a
parent query is still pending. Concurrent queries on the current handle remain
allowed when no child savepoint is open. Await every effect before returning:
unfinished child scopes fail the boundary and are closed before its connection
is released; delayed callbacks cannot write through their closed handles. BYO
database decorators must forward the actual transaction/savepoint callback
handle, including when a facade reuses its own object identity. SQL
instrumentation belongs to each logical callback: keep get/decorate/restore for
`query`, `exec` and optional `queryArrays` inside that callback. These
assignments do not change the backing adapter or instrument nested/later
callbacks. Wrap each actual child callback to observe its SQL; a captured parent
method cannot run while a child owns the connection. Framework-opened operation,
job, relay-consumer and workflow transactions own this cleanup; a context
factory cannot close a transaction an outside caller opened itself. A BYO
adapter may reuse one raw object serially. If it changes a mutable active
connection, it must serialize callbacks or provide independently bound handles;
overlapping raw callback identities are refused, not merged into one lifetime.
Tasks, transitions, schedule and cross-module calls closed over from the outer
ctx retain their own boundaries. Outside an open transaction `ctx.savepoint`
refuses.

Reaching a _second_ database is a different door — `ctx.datasource(name)`, §10 —
and its statement text lives under `queries/` too, for the same reason. It
refuses the same transaction-control statements.

## 5. Modules

Group related resources into a **module**. Its tables live in a dedicated
Postgres schema, and it declares its cross-module contract explicitly.

<!-- @conformance:skip reason=fragment form=local-context context=license,licenseEvent,product -->

```ts
// license_system.module.ts  (the `*.module.ts` suffix, same placement convention as *.resource.ts)
import { defineModule } from "hazelnut";
export const licenseSystem = defineModule({
  name: "license_system",
  resources: [product, license, licenseEvent],
  deps: ["billing"], // modules this one may call
  exposes: ["issue"], // ops other modules may call via ctx.modules.<this>.issue
  exposesRead: ["licenseView"], // views other modules may read via ctx.reads.<this>.licenseView
});
```

A module reaches another **only** through a declared dependency's surface, or
via events — never a direct table read:

<!-- @conformance:skip reason=fragment form=function-body context=ctx -->

```ts
await ctx.modules.billing.charge({ amount: 500 }); // a `deps` + `exposes` op
// With exposes:["create","update","restore"], built-in calls identify their resource:
// await ctx.modules.billing.create({ resource: "invoice", data: { ... } });
await ctx.reads.billing.invoiceView({ limit: 10 }); // an `exposesRead` view — page, not find-by-id
```

Cross-module reads use a declared narrowing view or an explicitly exposed
resource-carrier `find`/`list`/`count`. Both retain their declared visibility
and privacy boundary; neither authorizes reading the producer's table directly.
An exposed custom operation name has to belong to one resource in that module. A
built-in verb such as `list` stays the resource-carrier call, so a custom
operation of that same name cannot be exposed.

A `tx: "read"` caller cannot invoke a dependency's write operation or CRUD
write; the call returns `tx/read-op-no-write`. Dependency work and
`ctx.readModels.<name>.read()` use an independent base connection. While a
caller transaction is open on a single-connection adapter such as PGlite,
`ctx.modules`, `ctx.reads`, and that read-model read refuse with
`transaction/nested-base-unavailable` before waiting on that occupied
connection. A default transaction-free PGlite read can still call a dependency
read or a read model. A read with `deadlineMs` holds a transaction, so it
follows the same refusal. A PostgreSQL pool needs an available independent
connection; dependency commits remain independent of the caller's eventual
rollback.

A subscriber, worker, job, or workflow binds `ctx.data` to **one** module: set
`module: "billing"` on the declaration, or omit it for the flat `app` resources.
An unbound context that can see two resources of the same name throws when that
name is used. Cross-module writes go through `ctx.modules`, the same as an op.

| Verb              | Read is                       | Reach for it when         |
| ----------------- | ----------------------------- | ------------------------- |
| `defineView`      | computed on demand            | the query is cheap enough |
| `defineReadModel` | stored, eventually consistent | it is not                 |

A view is off MCP, HTTP, and `ctx.reads` until you opt in. `mcp:` publishes an
agent tool. Exposed built-in CRUD/count/restore calls use a resource carrier,
for example `ctx.modules.billing.restore({resource:"invoice",id})`;
update/delete also require the selected resource's expected version when
versioned. The producer's permissions, row policy and scope remain,
privacy/storage fields are withheld, and outer id/version/update stamps support
the next write. These calls use the same independent transaction boundary; an
authored operation with the same name keeps priority. The owning module's
`exposesRead` puts an over-form view on `ctx.reads`. Two over-form views of the
name a `sources` entry uses are refused. `http: { policy: "public" | "policy" }`
opts it into `GET /views/<name>`. `"public"` admits an anonymous caller into the
view (its `rowPolicy` still gates); `"policy"` refuses anonymous first. Leave
`http` off and there is no route.

For an over-form view, `rowPolicy: "owner_id"` is the machine-readable owner
shorthand: the named source column must be string-shaped, and the framework
filters to the caller's own rows (anonymous callers own none). A cross-source
`run` view has no single row column, so it keeps the explicit actor-gate
function form: `(actor) => can(actor, …) ? all() : none()`. The gate is not a
row filter: an answer that lowers to FALSE — `none()`, an empty `or()`,
`inArray(x, [])` — is `forbidden`, and any other answer admits every caller.

A view's `shape` is MCP-only: it computes or renames the redacted rows for the
agent tool. HTTP returns the redacted rows without that shaper. For a run-form
view, narrow or compute the rows inside `run` if both doors must return that
same shape; do not use the agent shaper as an HTTP disclosure boundary.

A read model lives on the base database, never inside the operation's
transaction, and threads `ctx.scope` when scoped:
`ctx.readModels.<name>.read(q?)`. On a single-connection adapter, calling it
while that transaction is open refuses with
`transaction/nested-base-unavailable` instead of waiting.

For a `temporal` source, or an `expiry` source with `purge: false`, the clock
can change source liveness without a write and therefore without an outbox
event. A `softDelete` source also registers the healer so a missed tombstone
maintenance job can be repaired. The enabled scheduler revisits these sources
hourly through `<source>:readmodel-resync`: a live row is projected again and a
window-closed or expired row is removed. A stored read model is consequently
eventually consistent across that interval; enable the scheduler when a source
has this time-driven lifecycle. It scans source rows and cannot recover the
identities of rows already physically removed by raw SQL outside framework
maintenance.

Declare it on the module that owns the resource it projects:

<!-- @conformance:skip reason=fragment form=local-context context=item,stockLevels -->

```ts
export const inventory = defineModule({
  name: "inventory",
  resources: [item],
  readModels: [stockLevels],
});
```

That placement is what types the read. `ctx.readModels.stock_levels.read()` is
checked against the names this module declares, so a misspelling is a compile
error and the projection's own row shape reaches the handler. Declare it at app
level in a modular app and the boot refuses, naming the module to move it to — a
projection sitting one level above the resource it projects would work at run
time and be invisible to the type. An app with no modules keeps the app-level
slot, exactly as it keeps app-level `resources`.

A projection inherits the guards its source declares — one of them for free, one
you write. Fields marked `sensitive` or `encrypted` never reach it: `project` is
handed a row with those keys already gone, and a key you re-add under one of
those names is dropped again on the way into the table. Read the projection back
through any door — `read()`, raw SQL, drizzle — and the value is not there to
find.

Row narrowing is the half you write. A stored row is stamped once, for nobody in
particular, so a `rowPolicy` on the source resource cannot run again over it.
Give the projection its own gate — it takes the actor and answers `all()` or
`none()`:

<!-- @conformance:ts imports=defineReadModel,can,all,none,unsafeRowPolicy -->

```ts
export const stockLevels = defineReadModel({
  name: "stock_levels",
  source: "item",
  project: (row) => ({ title: row.title, qty: row.qty }),
  rowPolicy: unsafeRowPolicy((actor) =>
    can(actor, "stock:read") ? all() : none()
  ),
});
```

Two things ask for that gate, and either one alone is enough: the source carries
a `rowPolicy`, or an operation you expose reads the projection through
`ctx.readModels`. Leave the gate out in either case and boot refuses, naming the
projection and what asked for it. A gate answering `none()` — or one that throws
— returns zero rows, never a partial read.

Write the gate so it SHUTS for an unauthenticated caller, and test that with
`isAnonymous(actor)` rather than `actor ? … : …`. An unauthenticated request
arrives holding an actor — an anonymous one — so a null-check reads as "somebody
is here" and hands the whole projection over. Boot refuses a gate it can open
that way, and the message says which caller opened it.

`can(actor, …) ? all() : none()` is the right shape HERE and the refused one on
a resource, and the difference is the row. A projected row was stamped once, for
nobody in particular — this gate is not lowered as a per-row conjunct, so all it
can decide is whether the caller reaches the projection at all. A resource row
does carry one, so the same spelling there answers "may they in" twice and
"which rows" never. Keeping `owner_id` in projected data does not enable row
filtering: the read-model gate is still all-or-nothing. `owned(...)` there
admits a non-anonymous caller; it does not select that caller's rows. An `id`
read narrows the source identity, not the caller's ownership. For owner-filtered
reads, use an over-form `defineView` with `rowPolicy: "owner_id"`; do not treat
projected owner metadata or an ownership-shaped gate as that row filter.

A view's `output` says what it yields. `json()` is the default — a narrowed row
set, so column projection applies. `output: binary()` marks a view that answers
a blob (an Excel export, a PDF, a CSV) and turns that demand off, because a blob
has no columns to narrow.

## 6. Custom operations

Anything beyond CRUD is a declared operation run through the **operation
pipeline** — validate → policy → transaction → handler → `Result`. You write it
as one value with **`defineOp`**; there is no second op-authoring helper. The
input type derives from the Zod `input` schema, never a hand-written twin, and
the handler receives the module's typed `ctx`. Keep framework-mediated work on
that declared surface and return a `Result`; this is authoring guidance, not a
runtime sandbox. Hazelnut does not intercept direct network, filesystem, or
process I/O performed by application code.

An operation states three things about itself, and leaving any of them out is a
`deno check` failure rather than a default.

**`tx`** — `"read"` or `"write"`. A write opens a transaction that rolls back on
`err`. The handler's `ctx.db` does not include an autocommit query, an
independent transaction, or reserve; those commit on another connection and
would remain after that rollback. A pooled read normally uses a real `READ ONLY`
transaction; the single-connection default can run without one. To wait on an
external model without holding a pooled connection, explicitly add
`readConsistency:
"statement"` to a read operation. Each owned DB call then uses
its own short `READ ONLY` transaction with the operation's SQL deadline (default
30 seconds; `0` opts out). There is no multi-query snapshot: another writer can
commit between calls. Transaction/savepoint/raw-pool escape handles are absent;
composed data/module reads retain the restriction. The provider's call deadline
and any request deadline remain separate. External datasources keep their own
credentials and transaction contract. The option is refused on writes. There is
no default transaction-mode decision: a read-only operation that fell through to
`write` would hold locks it never needed and could not be served from a read
replica.

**`policy`** — who may run it. Write `policy: requires("<perm>")` for the gated
case, or `policy: null` when the door really is open to everyone (a pre-auth
login). The open door is a decision you write down, never one you forget. A
policy receives a read-only `PolicyCtx`: it may inspect identity, scope, clock,
log, composed read surfaces and query results, but it cannot emit, enqueue or
schedule work, transition rows, start tasks or workflows, call a cross-module
operation, use a datasource, or access injected capabilities. Put framework
effects in `before`, the handler, or `after`, where the full transaction-bound
context makes a rejected operation leave no database or outbox work behind. A
policy itself runs in a database `READ ONLY` transaction, so even a
side-effecting SQL function cannot make a denied check persist a write. A
non-idempotent write may instead declare `admit(input, ctx)` for an intentional
pre-transaction durable charge such as a failed-login throttle: it runs only
after policy allows the request, and its database work survives a later rejected
operation.

**`idempotent`** — on a write only; see "Say what a retry does", below.

### Compose the operation body

Each hook is one function, not an array. The order is
`before → around(replace ?? handler) → after`, on both reads and writes.
`before(input, ctx)` can reject or return a replacement input; `ok(undefined)`
keeps the input, including any in-place mutation. Every successful `before`
strictly validates that value before the body runs. Invalid values return an
`internal` contract error and roll back the hook's database writes. The input
decoder runs once. If it uses transforms, coercion, defaults, catches or an
opaque schema wrapper, declare a separate validation-only `beforeOutput` schema
for the decoded handler value, even for an observer hook returning
`ok(undefined)`. That schema must not transform, coerce, supply defaults or run
catch/overwrite behavior; composition refuses an unprovable guard. Existing
opaque-input observers need this explicit schema when upgrading.
`replace(input, ctx)` substitutes for the handler when present.
`around(input, ctx, next)` wraps that chosen body: await `next()` to get its
`Result`, transform that result, or short-circuit without calling it.
`after(input, ctx)` runs only when the composed body succeeds; it returns
`Result<void>`, may reject, and does not replace the output. On a write these
hooks share the operation transaction, so an error rolls it back; read hooks
remain read-only. The separate `admit` accounting seam remains before the
transaction, not part of this body composition.

These are per-operation hooks, not a global middleware stack. Fetch-wrapping
decorates the HTTP boundary; operation composition also runs through MCP and
cross-module dispatch.

<!-- @conformance:ts imports=defineOp,ok,OpDecl,requires,z fixture=define-op -->

```ts
import { defineOp, ok, type OpDecl, requires } from "hazelnut";
import { z } from "zod";

// ctx typed against THIS module → every `ctx.data.<r>.*` is face-checked. The module file exports the alias
// (`export type LicenseSystemCtx = Ctx<typeof licenseSystem>` — `hazelnut add module` scaffolds that line),
// and this import is TYPE-ONLY: erased at runtime, so there is no module cycle even though the module
// re-exports the ops.
import type { LicenseSystemCtx } from "./license_system.module.ts";

const issueInput = z.object({ key: z.string(), productId: z.string() });

export const issue: OpDecl<z.output<typeof issueInput>, { id: string }> =
  defineOp({
    input: issueInput,
    policy: requires("license:issue"), // deny-by-default; only this perm may run it
    tx: "write", // required on every op: "write" opens a transaction and rolls back on err
    idempotent: true, // required on a write op — see "Say what a retry does", below
    handler: async (input, ctx: LicenseSystemCtx) => {
      // ctx.data.<r>.create — the framework write path (scope stamp, audit, sequence number, key management,
      // unique-violation → err("conflict")). NEVER a raw create(ctx.db, model, …), which bypasses all of that.
      const minted = await ctx.data.license.create({
        key: input.key,
        productId: input.productId,
      });
      if (!minted.ok) return minted; // a duplicate key surfaces err("conflict") — propagate; the transaction rolls back
      // ctx.emit — carries the scope and trace stamp plus the sensitive-field redaction gate, in the SAME
      // transaction (no dual-write gap). NEVER a raw emit(ctx.db, …), which publishes cross-scope and unredacted.
      await ctx.emit({
        aggregateType: "license",
        aggregateId: minted.value.id,
        topic: "license.issued",
        payload: { key: input.key },
      });
      return ok({ id: minted.value.id });
    },
  });
```

Bind it to a route with an `http` key on the resource. The same operation is
then reachable over HTTP, over MCP, and cross-module — one pipeline, one
`Result → err.kind → HTTP status` contract. An instance operation mounts at
`POST /<plural>/:id/<op>`; a collection operation mounts at
`POST /<plural>/<op>`. Declare `at: "collection"` on its HTTP route card to
choose that path explicitly, even when the input has an `id` field; without
`at`, the absence of an input `id` selects collection routing. The `<plural>`
segment is the resource's `path` when you set one, otherwise the default
`name + "s"` (so `note` → `/notes`). `name` is the table and permission identity
— set `path: "entries"` on `name: "entry"` when you need a real English plural
on the wire.

Authentication runs before input validation by default. On an HTTP route card,
`authnFirst: false` opts into validate-first: malformed input returns 400
without invoking the resolver chain, while valid input still resolves the actor
and enforces policy. This saves authentication work but exposes input validation
to unauthenticated callers; it is not an authorization bypass. The rate limit
still applies per caller: a valid request is charged to the signed-in caller
before it runs, and a request the validation refuses is charged to the shared
anonymous budget.

Custom operations may announce retirement with ISO date strings in `deprecated`
and `sunset`, and a successor operation segment in `replacedBy`. HTTP emits
`Deprecation`, `Sunset`, and
`Link: </<plural>/<replacedBy>>; rel="successor-version"` respectively;
`replacedBy` is not an absolute URL or an automatic redirect. These are notices,
not enforcement of a cutoff; they do not add MCP lifecycle annotations or change
tool availability.

For CRUD, `http: "public"` opens the permission gate. On a custom operation, an
authored non-null `op.policy` still runs even when its HTTP route is `"public"`;
that route mode only avoids an auto-seeded default. The declaration
`policy: null` explicitly means no op-policy gate. `external: true` skips an
authored policy on that HTTP route because the upstream caller has already
authorized. That exemption does not cross to a direct MCP call: an auto-CRUD MCP
write still follows its declared permission posture, and only `policy: "public"`
opens it on both surfaces. A custom handler's arbitrary return is not
automatically filtered by `rowPolicy`; row access through `ctx.data` is.

### What an operation's result may carry

Your handler chooses the value, so the framework cannot build the response the
way it builds a `list` response. It subtracts instead: a column a FEATURE minted
for you — `version`, `deleted_at`, `expires_at`, `scope_key`, the `*_by_*` pair,
a rollup counter — is removed by the withheld fold before aliases unless a read
route of that same resource names it in `columns`. Sensitive-field processing
can still remove or mask that name. An approved top-level `outputAliases`
destination can reuse a withheld wire name. Return the original value under a
name of your own (`{ createdAt: row.created_at }`) when you want it on the wire.

The subtraction is by NAME and it is app-wide, so two resources can collide: if
one resource turns on `versioning` and another declares a business field it
happens to call `version`, that field is subtracted from operation results too.
Boot says so, once, naming the field, the resource that loses it and the
resource that mints it. Give the handler's field a distinct name. Its own
`list`/`find` projection follows the resource's declared columns.

`hazelnut verify` enumerates the whole withheld-name set as
`wiring/op-door-withholds`; it is a warning, not a ship blocker. Boot prints
only specific declared-field collisions. For a fresh handler result, a declared
root object `output` rejects an undeclared top-level field before redaction: the
operation returns `internal` and transactional database writes roll back. Nested
objects follow their authored schemas and may strip, reject or preserve extra
fields. After output parsing and sensitive-field processing, the withheld fold
reports each name it actually removes once per process. A sensitive name already
dropped on HTTP does not reach that report; MCP masks first, so its withheld
fold can still report the name. This includes names introduced by an output
transform or by a handler with no declared `output`. An idempotent replay reuses
its stored shaped result without re-running the current output schema, then
applies current redaction and aliases. The same withheld fold applies at HTTP
and MCP operation doors, including nested objects.

`wiring/op-output-withheld` blocks `verify` when another resource's withheld
column collides with a field in a served operation's `output` schema or MCP
`shape`. The finding names the operation, the affected surface and the resource
that mints the column. Give an app-owned response field a distinct name in the
handler and schema. For a top-level field, keep the existing wire name with
`outputAliases`. For example, use
`output: z.object({ reportVersion: z.number() })` with
`outputAliases: { reportVersion: "version" }` and return
`ok({ reportVersion: 7 })` from the handler. The response carries
`{ "version": 7 }`. Use the final wire name in an MCP pick such as
`shape: ["version"]`. The source must survive redaction and the destination must
be unused in the declared output. Sensitive and encrypted names are reserved on
both sides. Coordinate wire changes with existing clients. Regenerating surface
locks does not clear the finding.

Declared `sensitive` / `encrypted` names are subtracted the same way (dropped on
HTTP, masked on MCP). An operation's declared `output` still types what the
handler must return; the OpenAPI 200 schema documents the post-subtraction wire
shape, not the pre-redaction object.

### Say what a retry does

A write operation must declare `idempotent`. There is no default: leave the line
out and `deno check` refuses the declaration.

```
Property 'idempotent' is missing in type '{ input: …; tx: "write"; handler: … }'
but required in type '{ readonly tx: "write"; readonly idempotent: boolean; }'.
```

Write `idempotent: true` and a caller **may** send an `Idempotency-Key` header;
a resend carrying the same key returns the first call's result instead of
running the handler again. **Omit the key and every call still runs** — the
declaration opens the replay door; it does not invent a key. Write
`idempotent: false` and every call runs — which is what you want when each call
is a new fact (a new message on a thread), and what you do not want when it
charges a card.

For generated CRUD, opt in with `features: { idempotency: true }` and supply
`crudIdempotencySecret` to `createApp`: a base64-encoded, randomly generated
32-byte secret dedicated to this purpose. All replicas must share it; retain it
until outstanding retry claims expire or are reconciled. Changing it earlier
causes those retries to conflict. A missing or malformed secret refuses boot. An
individual HTTP or MCP CRUD door can opt out with `idempotent: false`. The key
is optional. A keyed CRUD call requires an authenticated actor and rechecks
current row authorization on replay. HTTP returns `403` for an anonymous keyed
call, even on a public door. Changed input, precondition, version pin or batch
mode under the same key conflicts once the stored receipt is authorized.
Single-row and batch calls share a key namespace; reusing a key across these
forms returns 404 when the stored receipt cannot be safely reauthorized. A
hard-deleted row cannot be reauthorized, so retrying that delete returns 404
even when its first attempt succeeded. This CRUD contract is separate from
custom-op replay below.

For an idempotent custom write that allows anonymous execution, an
unauthenticated request has the shared actor id `"anonymous"`. Within that
operation and scope, anonymous callers who reuse a key share the claim and
receive its stored first result. Generate a high-entropy key once per logical
request and reuse it on retries. Authorization still depends on the operation's
policy.

Nightly purge keeps a claim beyond seven days while it is still heartbeating: a
row must be older than seven days and either have its result stored or have
`locked_at` older than one day. An old live claim is not an abandoned claim.

The stored result is masked before it reaches `_idempotency`: an `encrypted` or
`sensitive` field of a row the handler read through `ctx.data` is never retained
there as plaintext. HTTP and MCP apply their own response projection to both the
first result and a replay. A trusted in-process call can receive plaintext on
its first execution but receives the masked retained value on replay; do not
treat the replay store as a plaintext response archive. Object key order on that
first result is the order `jsonb` stored, the same order a replay of the same
unmasked value has.

The key's in-flight claim is a crash-recovery lease, not the seven-day replay
retention window: it is five minutes by default, or a positive
`idempotencyLeaseMs` on that operation. A fresh peer gets `409`; a hard-crash
claim is reclaimed and re-runs after its lease becomes stale. On a concurrent
database the framework heartbeats a slow live claim every third of its lease,
generation-fenced so an old runner cannot refresh a newer claim. Only one
heartbeat query may be outstanding: a stalled refresh skips later beats instead
of building a database-pool convoy, and the bare lease remains the recovery
fallback. An idempotent write must declare a finite SQL statement deadline
(default 30000 ms) and a strictly longer lease: boot refuses `deadlineMs: 0`,
equal windows and a deadline above the effective lease. The native adapter
renews on an independent short connection, including with pool `max: 1`. Custom
adapters need independently runnable heartbeat queries to extend a live lease. A
delayed beat may renew its same generation after expiry while no peer has
reclaimed it; the generation check prevents it refreshing a replacement. If
claim cleanup fails after a rolled-back operation, the caller keeps the original
failure and provenance records `claimReleaseFailed: true`. Its key can remain
conflicting until normal lease expiry/reclaim; cleanup failure does not commit
the rolled-back business work. A SQL statement deadline does not bound
JavaScript or external I/O; use signal-aware provider calls and provider
idempotency. Losing a lease fences the late database commit, but external
effects may repeat. The operation body must still tolerate a crash-and-retry.

A read operation (`tx: "read"`) takes no verdict at all, and declaring one there
does not compile: nothing on the read path would ever consult it.

### If `deno check` says TS7022 or TS2456

Type inference can follow an operation's context back through the resource or
module containing it. A `resources:` value also has to exist before its
initializer evaluates. These two complete forms keep the declaration graph
acyclic.

**(a) Own-resource operation: declare a base witness before the operation.**
`licenseBase` defines the schema and features once. The operation uses it as its
value witness; the final `license` spreads that same declaration and adds the
operation. Register only the final resource in the module. The exported
operation keeps an explicit `OpDecl`; its context derives from the already
initialized base, without naming a later module in its own type.

<!-- @conformance:ts imports= -->

```ts
import {
  defineModule,
  defineOp,
  defineResource,
  ok,
  type OpDecl,
} from "hazelnut";
import { z } from "zod";

const licenseBase = defineResource({
  name: "license",
  schema: z.object({ key: z.string() }),
  features: { versioning: false },
});
const issueInput = z.object({ key: z.string() });

export const issue: OpDecl<z.output<typeof issueInput>, { id: string }> =
  defineOp({
    resources: [licenseBase],
    input: issueInput,
    policy: null,
    tx: "write",
    idempotent: true,
    handler: async (input, ctx) => {
      const minted = await ctx.data.license.create({ key: input.key });
      if (!minted.ok) return minted;
      return ok({ id: minted.value.id });
    },
  });

const license = defineResource({ ...licenseBase, operations: { issue } });
export const licenseSystem = defineModule({
  name: "license_system",
  resources: [license],
});
```

**(b) Inline operation on a later sibling: declare the witnesses first.** Here
`license` exists before `licenseActions` evaluates `resources: [license]`, so
the handler's `ctx.data.license` is inferred without an exported operation
annotation.

<!-- @conformance:ts imports= -->

```ts
import { defineModule, defineOp, defineResource, ok } from "hazelnut";
import { z } from "zod";

const license = defineResource({
  name: "license",
  schema: z.object({ key: z.string() }),
  features: { versioning: false },
});

const licenseActions = defineResource({
  name: "license_action",
  schema: z.object({}),
  features: { versioning: false },
  operations: {
    issue: defineOp({
      resources: [license],
      input: z.object({ key: z.string() }),
      policy: null,
      tx: "write",
      idempotent: true,
      handler: async (input, ctx) => {
        const minted = await ctx.data.license.create({ key: input.key });
        if (!minted.ok) return minted;
        return ok({ id: minted.value.id });
      },
    }),
  },
});
export const licenseSystem = defineModule({
  name: "license_system",
  resources: [license, licenseActions],
});
```

Inlining alone does not break an initialization cycle. Do not put
`resources: [license]` inside `license`'s own initializer: that reads the value
before it exists, causing a type error and a `ReferenceError` if checking is
bypassed. Use (a) for an operation that accesses its own owning resource, or
move the operation to a later sibling as in (b).

Keep the `resources:` witness in both forms; it supplies the handler's typed
data face from declarations that already exist. Neither form needs a cast or a
manually copied row type. For an operation in a separate file, the earlier
"Compose the operation body" example shows the other supported anchor: an
explicit `OpDecl` and a type-only imported module context. That separate-file
recipe does not make a same-file `Ctx<typeof containingModule>` cycle safe.

An operation that reaches `ctx.data` with neither anchor does not compile.
`deno check` reports the fix in place of the type:

```
Property 'licnese' does not exist on type '{ readonly "this op declares no
`resources:` witness and no `ctx:` annotation, so ctx.data has no typed face —
add `resources: [<the decls this op touches>]`, or annotate `ctx: Ctx<YourModule>`
": never; }'.
```

An operation that never touches `ctx.data` needs no anchor and compiles as it
is: the requirement lands on the face it protects, not on every declaration.

A `resources:` value is one of three shapes — the declarations array
(`[license, product]`), a single declaration (`license`), or a whole module
(`licenseSystem`). Anything else is rejected on the line you wrote it.

### Seeding data outside a request

"Never a raw `create`" is about **handler** code. A test fixture or an
operator-owned bootstrap job has no caller request context to bind, so the raw
verb is the sanctioned path for trusted setup values — off the barrel, so
reaching for it is deliberate. It must not process request or caller-provided
input.

<!-- @conformance:skip reason=fragment form=local-context context=app,db implicit=m -->

```ts
import { create } from "hazelnut/data/repo.ts"; // OFF-barrel trusted seed seam (not for caller input)
// resolve the resource model from `app.model`, pass a BARE seed ctx (`{ actor, scope }`), then the positional
// `create(db, model, ctx, values)` — the framework write path still stamps scope and hashes any `password()` field.
const productM = app.model.find((m) => m.name === "product")!;
await create(db, productM, { actor: null, scope: "public" }, {
  name: "Widget Pro",
  seats: 5,
});
```

A fixture that needs a row in a **non-initial** state should create it at the
declared initial state, then use `transition`, the out-of-request sibling on the
barrel: `transition(db, model, { actor, scope }, id, "active")` walks a declared
edge and refuses one you never declared, exactly as `ctx.transition` does in a
handler. Note that the explicitly imported raw `create` above is a trusted
escape hatch: it bypasses the normal HTTP/MCP and `ctx.data` status guards and
can seed any enum value. Keep it out of caller-request paths; use it only for
test fixtures or operator-owned bootstrap jobs with trusted values (and
framework correction internals).

## 7. Authz & identity

**Perms derive from the resource**, so a rename cannot drift the key:

<!-- @conformance:ts imports=Actor,can,derivePerms,requires fixture=permission-source -->

```ts
const perms = derivePerms(license); // { issue: "license:issue", create: "license:create", … }
declare const actor: Actor;
can(actor, perms.issue); // check
requires(perms.issue); // gate an op
```

`definePerms({ license: ["issue", "revoke"] })` is the escape for keys no
resource seeds. A resource's `capabilities: ["viewAll"]` seeds its extra
`<resource>:viewAll` vocabulary for an escalation ramp, in addition to CRUD,
operations and `read`. Vocabulary is not a grant: the actor must hold that key;
ordinary CRUD permissions do not automatically grant the capability.
`derivePerms` also seeds a `read` alias (`license:read`) so
`requires("license:read")` resolves; HTTP `list`/`find` stay row-policy-gated
and are not denied by that key.

### Omit `policy` on a custom operation {#omit-policy}

Write `policy: requires("license:issue")` when a named permission is the gate,
or `policy: null` when the door is public (a login). Omitting the key is not a
default: `defineOp` is a type error, and `createApp` refuses
`op/decisions-written`. A policy you did write is the only gate.

### Roles, bundles, and multi-key gates

`requires` gates on one key. Past that: **`requiresAll(...)`** demands every
key, **`requiresAny(...)`** at least one. Both helpers deny everyone when called
with no keys, including anonymous callers. Use `policy: null` for an explicitly
public operation. The lower-level set predicate `canAll(actor, [])` retains its
empty-set identity; it is not an empty authorization policy.

A role is a **bundle**: one key that grants several. Declare the vocabulary
once, and build actors through it, so the closure resolves at authentication and
every later `can()` stays a set lookup.

<!-- @conformance:ts imports=buildExpansion,can,claimResolver,group,requiresAll,requiresAny -->

```ts
const vocab = {
  bundles: { "role:agent": group("ticket:assign", "ticket:resolve") },
  implies: { "ticket:resolve": ["ticket:reply"] }, // holding one key grants another
};

const actorFrom = claimResolver(vocab); // (id, type, grantedKeys) => Actor
const agent = actorFrom("u-1", "user", ["role:agent"]);

can(agent, "ticket:assign"); // true — the bundle grants it
can(agent, "ticket:reply"); // true — `implies` grants it transitively

const policyAll = requiresAll("ticket:assign", "ticket:resolve"); // every key
const policyAny = requiresAny("ticket:reply", "ticket:reopen"); // at least one

// the resolved graph as data — pin in a test what a role is actually allowed to do
const graph = buildExpansion(vocab); // Map<key, Set<keys it grants>>
console.log(policyAll(agent), policyAny(agent), graph.get("role:agent"));
```

Call `claimResolver` **once** at startup and reuse the returned function: it
precomputes the transitive closure, so an actor built through it carries a flat
claim set and a permission check never walks the graph.

### `rowPolicy` — which rows

For simple ownership, prefer the checker-readable form `rowPolicy: "owner_id"`.
Any executable policy — including `owned(...)` fragments and read-model gates —
must be explicitly wrapped with `unsafeRowPolicy(fn)` from `hazelnut/query`.
That wrapper marks a conscious escape from inspectable policy data; it does not
freeze or cache the callback. The callback still runs for every applicable
actor/request, and boot probes are not proof of arbitrary code or mutable
closure state. Both `createApp` and low-level `createRouter` refuse an unwrapped
callback.

The wrapped form is `unsafeRowPolicy((actor) => Where)`, folded into a
six-conjunct stack:

```
scope ∧ softDelete ∧ expiry ∧ temporal ∧ rowPolicy ∧ caller-where
```

`{ field: value }` covers equality. Past that, the condition algebra is on the
barrel — mint a typed field proxy once and a mistyped column fails to compile:

<!-- @conformance:ts imports=Actor,Fragment,eq,fields,or,owned,unsafeRowPolicy -->

```ts
type Row = { status: string; ownerId: string };
const f = fields<Row>();
const rowPolicy: Fragment<Row> = (a) =>
  or(eq(f.status, "public"), owned(f.ownerId)(a));
const policyForResource = unsafeRowPolicy(rowPolicy);
```

Builders: `eq` `ne` `gt` `gte` `lt` `lte` `inArray` `like` `isNull`.
Combinators: `and` `or` `not` `all` `none`. Actor fragments: `owned` `relate`
`ramp` `sharedVia` `withinScope` `andPolicy` `orPolicy`.

A relation grant's lifecycle is explicit:
`relate(actor).via("share", {
softDelete: true, expiry: true, temporal: true })`
must name each lifecycle feature declared by the `share` resource. The helper
receives only the grant name and cannot infer its declaration; omitting a flag
leaves that conjunct out of `EXISTS`, so a revoked, expired, or no-longer-valid
grant may still authorize.

Scope is not a flag. When `share` is scoped, the `EXISTS` joins only grants
written in the request's scope, so a grant from another scope opens nothing.
`createApp` refuses a scoped resource whose grant is not a scoped resource of
the same module (`authz/relate-scope` in `refusals.md`).

`asOf` is data time-travel, not authorization time-travel. It evaluates the
source resource's `temporal` and `expiry` predicates at the requested instant
(`deleted_at` liveness — softDelete or rectifiable — remains live-now). A
`relate(actor).via(...)` grant's own soft-delete, expiry, and temporal checks
remain at the present time, so an expired, revoked, or past-only grant never
reappears merely because the source is read in the past.

Temporal resources expose ISO `asOf` on GET list/find, QUERY, curated MCP
list/find/count and the corresponding typed-client calls. Count is independently
opted in with `http.count` / `mcp.count`: GET `/<plural>/count` takes
`where/search/asOf`, MCP takes `filter/search/asOf`, and the typed `count(...)`
returns a number. It applies the same visibility stack and cannot be requested
implicitly through a list or `Prefer:count`. Views, MCP `resources/read`,
`listPage` and tree walks retain their own live-now signatures.

`http.restore` and `mcp.restore` independently curate soft-delete restore. HTTP
POST `/<plural>/:id/restore` takes a JSON options object; MCP takes
`{id,options?}`; the client uses `restore(id,options?)`. Restore reuses update
permission and returns `{restored:true,version?}` with the HTTP ETag. A unique
key reused by a live row is a generic conflict, with no winner id or database
clause. Per-row expiry may be renewed with a future ISO `expires_at` or null;
fixed-after expiry has no override. Temporal create accepts `valid_from` and
`valid_to`; update may close `valid_to` but cannot rewrite `valid_from`.

### `scope` — whose rows

Generic row-scoping. There is no `tenant` or `org` in the core. A scoped
resource stamps the resolved value on write and conjoins it on read, always
through a column named `scope_key` — `key` is a required label on the config
object, not a column name; it never renames anything. Served `createApp` refuses
to boot without a resolver; a raw `createRouter` does not attest `resolveCtx`
and skips that guard.

<!-- @conformance:skip reason=fragment form=local-context context=tenantOf -->

```ts
// per-actor
defineConfig({
  scope: { key: "scope", resolve: ({ actor }) => actor?.id ?? "public" },
});

// multi-tenant — a recipe over the same primitive
// withTenant/tenantOf come from hazelnut/authz/auth.ts (off-barrel: tenant is yours, not the core's)
defineConfig({
  scope: {
    key: "tenantId",
    resolve: ({ actor }) => tenantOf(actor) ?? "public",
  },
});
```

**Resolve from a verified actor or trusted origin, never a client header.** An
`x-org` header lets a caller cross scopes by editing a request. Served boot
refuses a resolver that answers differently when only headers change
(`scope/resolver-header-spoofable`). Derive from the authenticated actor
(`withTenant` / claims), or from a server-trusted request axis such as Host.
Pathname and query parameters are caller-controlled too and cannot choose the
scope. Password login and refresh need the issuing partition before
authentication; use a trusted-origin mapping for that flow. See the “Email and
password login” section below for resolver composition.

Runtime operations capture a read-only actor snapshot for each invocation.
Claims, identity and tenant cannot be changed by operation or background logic;
new requests and stream reauthorization use the resolver's current identity.
Extra own actor fields may contain scalar values, plain objects and arrays; they
are copied and frozen recursively. Functions, accessors, inherited extensions
and other object types are refused with `actor/snapshot-unsupported`; represent
those values as plain data in the resolver. Custom adapters and application code
remain trusted and are not isolated by an in-process sandbox. Actors must also
have a nonempty string ID, a `user`, `agent` or `system` type, and a consistent
readonly set of string claims. An invalid type or claims set returned by an HTTP
or MCP auth resolver fails the request with `503 auth_unavailable`. Bind a
tenant in the resolver before it returns: the invocation snapshot cannot be
rebound. Custom context methods run with their original trusted receiver. An
absent, blank or non-string ID is treated as anonymous and carries no claims.

`withTenant(actor, tenantId)` binds the tenant to that exact authenticated actor
object. It deliberately leaves an anonymous actor unbound, so a tenant
row-policy stays closed when a resolver found no caller. Finish any object
spread/normalisation first: a spread or clone is a new identity and must be
bound again before `tenantOf` can resolve it.

**A background caller inherits the scope it came from.** A subscriber or a job
is not an all-seeing principal: the scope travels with the event, so a
subscriber handling tenant A's event runs scoped to tenant A, and a chained call
re-stamps the current scope at every hop. There is no "system" caller that sees
every partition.

Crossing partitions is a declared pair on `defineSubscriber` / `defineWorker` —
`scope: "cross"` together with `crossScope: true`, and the two are one shape, so
declaring the mode without the acknowledgement does not compile. **Declaring it
records the intent; it does not widen your reads.** `ctx.data` still answers
within the scope the handler was given, so a cross-partition report is a query
you write or a job that walks the partitions one at a time — not a flag that
makes `list` see everything.

### The auth seam

<!-- @conformance:skip reason=fragment form=local-context context=config,myResolver -->

```ts
createApp(config, { db, auth: defineAuth({ resolvers: [myResolver] }) });
```

An ordered chain; first non-null wins and becomes `ctx.actor`. A resolver that
throws fails **closed** — HTTP 503 with `body.error.kind: "auth_unavailable"`,
never anonymous. Handler code cannot fabricate an actor.

### Email and password login {#password-login}

Self-hosted human login is a shipped recipe, not code you write: a `password()`
field carries the hash, factories mint the operations, and one resolver turns
the access token back into an actor.

<!-- @conformance:resource -->

```ts
// accounts.module.ts
import { defineAuth, defineModule, defineResource } from "hazelnut";
import { password } from "hazelnut/schema";
import {
  passwordAuthResolver,
  passwordLogin,
  passwordLogout,
  passwordRefresh,
  passwordRevokeOtherSessions,
} from "hazelnut/crypto";
import { z } from "zod";

// Supply a strong project secret (32 characters minimum). Keep it identical across replicas and restarts.
const SECRET = Deno.env.get("AUTH_SECRET");
if (!SECRET) {
  throw new Error(
    "Set AUTH_SECRET to a stable project signing secret before starting the app.",
  );
}

const appUser = defineResource({
  name: "app_user",
  schema: z.object({
    email: z.string(),
    pwd: password(), // hashed on write; never read back; empty is refused
    roles: z.array(z.string()).default([]),
  }),
  // Every resource reachable by a second writer states its concurrency posture. `false` here says
  // last-write-wins is right for an account row; `true` mints a `version` column and makes update AND
  // delete refuse a stale write. Leave it out and boot refuses — it will not pick the racier answer for you.
  features: { versioning: false },
  operations: {
    login: passwordLogin({
      userResource: "app_user",
      schema: "accounts", // the module's Postgres schema; omit it for a flat public-schema user
      identifierField: "email",
      passwordField: "pwd",
      secret: SECRET,
      rolesField: "roles", // minted into the access token's `roles` claim
      issuer: "my-app",
      audience: "api",
    }),
    // `rolesFrom` re-reads that column on refresh, so a grant or a revocation lands at the next refresh
    refresh: passwordRefresh({
      secret: SECRET,
      rolesFrom: {
        userResource: "app_user",
        schema: "accounts",
        field: "roles",
      },
      issuer: "my-app",
      audience: "api",
    }),
    logout: passwordLogout({ secret: SECRET }),
    others: passwordRevokeOtherSessions(),
  },
  http: {
    login: "public",
    refresh: "public",
    logout: "public",
    others: "public",
  },
  rowPolicy: "id", // a signed-in caller reads only their own row; anonymous is denied
});

export const accounts = defineModule({
  name: "accounts",
  resources: [appUser],
});

// wire at boot: createApp(config, { db, auth: bearer })
export const bearer = defineAuth({
  resolvers: [
    passwordAuthResolver({
      secret: SECRET,
      // Where an actor's roles come from. There is no default, because the two answer a revocation
      // differently: `"from-token"` reads them from the access token, so a revoked role stays live until
      // that token expires; a function is asked on every request and is current.
      roles: "from-token",
      issuer: "my-app",
      audience: "api",
    }),
  ],
});
```

What each piece guarantees:

`AUTH_SECRET` is supplied by your project, including in local development; the
recipe refuses to start without it. Store it outside source control and use the
same value across replicas and restarts. A random key per process makes another
replica reject access tokens and refresh credentials minted by the first one.
Changing the key is an intentional credential rotation, not a restart default.

The session and credential-throttle stores are created when your app declares a
`password()` field or installs a password login, refresh, logout or
revoke-other-sessions recipe. A refresh/logout-only app can use an external
identity store without inventing a local password column. Apps using neither
create neither store. The matching retention jobs use the same condition.

- **`passwordLogin`** and **`passwordRefresh`** return
  `{ accessToken, refreshToken, expiresIn, tokenType: "Bearer" }` with
  `Cache-Control: no-store`. `expiresIn` is the access bearer's lifetime in
  seconds. Wrong and unknown credentials have the same ordinary `forbidden`
  response. Credential lockout is a distinct HTTP 429 with `auth/throttled`,
  `Retry-After` and `RateLimit-*`; MCP keeps its tool-error channel with the
  same code/retry hints. The durable default is **10 attempts per 300 seconds**
  for the credential, resolved scope and trusted source. Known login identifiers
  use the actual identifier-column equality, so `citext` aliases share a
  counter; refresh uses the presented token id. Set
  `throttle: { max, windowSec }` on the relevant factory to override. This is a
  fixed window beginning at its first admission, and successful attempts consume
  it too. Supply `boot.clientIp` from a trusted peer source to separate callers;
  without it they share the conservative unknown-source counter. The
  pre-transaction admission survives a rejected login. Login also costs four
  units of the separate inbound request budget; HMAC refresh costs one. If the
  user resource is `scope:true`, the lookup ANDs `scope_key` from the request's
  resolved scope; an empty scope does not search every tenant. Declare
  `scopeFrom: "request"` on `passwordLogin`; boot refuses the combo without it.
  When more than one resource uses that name, `schema` selects which one
  supplies the columns, scope, and lifecycle fences. If the user resource hides
  non-live rows via `deleted_at` (`softDelete:true` or
  `immutable: { rectifiable: true }`), the lookup also requires a live row
  (`deleted_at IS NULL`). Expiry and temporal visibility fences apply too: a
  deleted, superseded, expired or not-current account cannot log in, and a
  `rolesFrom` refresh of that subject cannot renew. Access and refresh
  credentials are bound to the issuing scope; presenting either in another scope
  fails. Pre-auth scope derives from the trusted request origin, so ingress must
  validate Host/Origin rather than trusting arbitrary forwarded headers. Soft or
  hard `remove` of a `password()` identity also revokes every live refresh for
  that subject — including a `passwordRefresh` that omitted `rolesFrom` and
  therefore has no `deleted_at` fence of its own. A hard `remove` of a parent
  does the same for a `password()` account it owns, including an account owned
  by an intermediate row that is deleted with the parent. A `rectify()` that
  supersedes a `password()` identity revokes the same family on the old id.
  After the initial password check, login re-reads and locks the identity
  through token issuance; if a reset changed the password meanwhile, login
  verifies against the current hash again. A concurrent repo-owned delete or
  password change therefore cannot leave a newly issued refresh session behind.
- **The JSON body uses the schema field names.** `identifierField` and
  `passwordField` are the wire keys — here `email` and `pwd`. A body
  `{ "password": … }` is `unrecognized_keys`. There is no `username` /
  `password` alias.
- **The access token is short-lived and cannot be revoked immediately**, so its
  issuance TTL is capped at 900 seconds. Refresh credentials contain 256 random
  bits and are stored as domain-separated HMAC verifiers, rather than password
  KDF hashes. Rotation consumes a credential and returns a successor. A matching
  retry within `passwordRefresh.refreshReplayGraceSec` (default 30 seconds)
  returns the same surviving successor; matching reuse after that grace revokes
  the scoped subject family. Wrong secrets and other scopes cannot trigger that
  revocation. `refreshTtlSec` defaults to 30 days and slides on rotation,
  bounded by the original device session's `passwordLogin.refreshAbsoluteTtlSec`
  (default 90 days). Rotation does not reset that absolute cap. Persist each
  returned access/refresh pair together. Upgrading older unscoped credentials or
  pre-HMAC refresh records requires a new login. A successful `update` that
  changes a `password()` field (a caller-supplied new password through the write
  path) revokes every live refresh after the row write — a password change is a
  credential reset, so other devices and a stolen refresh cannot keep minting
  access JWTs under the old password, and a concurrent login cannot issue an
  unrevoked session. A refresh already in flight serializes with the family
  revoke, so its successor is revoked before the password change commits. A
  login that upgrades a stored hash under retired KDF parameters (`needsRehash`)
  does **not** revoke: that rewrite keeps the same credential, it does not
  change it. Soft or hard `remove` of that identity does the same family kill,
  so a refresh that omitted `rolesFrom` (no `deleted_at` fence) cannot renew a
  tombstoned account either.
- **`rolesField` is the perm transport.** Omit it and the token carries no roles
  claim. Under `roles: "from-token"` every `requires(...)`-gated operation then
  denies. A `roles: (sub) => …` resolver loads roles per request and does not
  need the claim. Which user holds which role stays your application's data.
- **`passwordAuthResolver`** reads `Authorization: Bearer <jwt>` and returns
  `null` for a missing, foreign-scheme, or invalid token — so the `defineAuth`
  chain falls through to the next resolver instead of failing the request.
  Access-token `exp` is exclusive: at or after its NumericDate, the token is
  invalid (this resolver does not add clock-skew leeway). `issuer` / `audience`
  are optional on all three factories. Name them on the resolver and the same
  values must be on `passwordLogin` and `passwordRefresh`, or every request
  after login is anonymous. Keep the factory directly in `defineAuth.resolvers`.
  To expand application grants or attach a tenant binding, pass
  `mapActor: (actor) => mappedActor` (sync or async); it runs after the JWT and
  issuing scope are verified and the declared role source resolves. Missing,
  invalid or cross-scope tokens never call it. Keep other credential resolvers
  in separate chain entries. Resolve the password flow's scope from the trusted
  origin before login; an actor-only scope cannot supply the same issuing
  partition before authentication. `createApp` copies a resolver's values onto a
  login/refresh factory that omitted them — name the pair on the resolver if you
  only write it once.
- **`verifyRefreshToken(db, token, { scope })`** answers the subject a stored
  refresh token belongs to, or `null`. **`revokeRefreshFamily(db, subject)`**
  kills every live refresh for that subject — the "sign out everywhere" door for
  your own session screens. `passwordLogout` closes the presented credential's
  device session in its issuing scope, including its rotation lineage, and only
  when its secret matches — the id before the dot is not enough. An authentic,
  unexpired rotation credential can close that device even outside the refresh
  retry grace; it cannot close another device or scope. Logout and refresh
  serialize on the same family lock, so a concurrent successor cannot escape
  logout. A password change already runs the whole family kill on write. The
  login flow needs none of either. The recipe's `others` operation accepts
  `{ refreshToken }`, proves the current scoped session and returns
  `{ revoked }` for other device refresh sessions. It preserves the current one
  and does not provide device inventory. Construct logout with
  `passwordLogout({ secret: AUTH_SECRET })`. Calls without a signing secret now
  refuse at construction; update existing logout declarations when upgrading.
  Logout charges a durable source budget followed by a credential/source budget
  within the resolved scope, each defaulting to ten attempts per 300-second
  fixed window. Changing token ids cannot evade the source budget, so callers
  behind one trusted source share that ceiling. Configure
  `throttle: { max, windowSec }` when needed. Over-budget calls return HTTP 429
  with `auth/throttled` and `Retry-After`; MCP carries the same retry hints.
  Unknown, expired, wrong-secret and already-dead sessions are admitted no-ops
  within the budget. Logout and family revocation stop future refresh; an issued
  bearer remains usable until expiry, at most 900 seconds from issuance. A
  browser EventSource cannot attach this Bearer header. Use an authenticated
  fetch streaming client for SSE or configure a cookie resolver using the
  [browser push setup](#notify-a-live-screen-when-a-topic-changes).

#### Credential defaults and bounds

<!-- credential-defaults:begin -->

| Door                        | Default / boundary                                                                                                                                                                                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `password()`                | Hashed on write and automatically unioned into `sensitive`; the hash is never selectable. New hashes use Argon2id `m=19456` KiB (19 MiB), `t=2`, `p=1`, a 16-byte salt and a 32-byte hash.                                                                                                     |
| `ctx.code.verifyHash`       | Malformed/unknown hashes return false. Stored Argon2id exceeding any current `m`/`t`/`p` parameter, or PBKDF2 exceeding 600000 iterations, returns false without deriving; it is not a request to spend arbitrary CPU/memory.                                                                  |
| Password hashing saturation | Four real worker lanes admit 4 derivations at once (about 76 MiB Argon2 memory) and cap queued waits at 2000 ms. Saturation is HTTP 504 with `kdf/overloaded`, `Retry-After: 1` and a safe retry hint on password writes, login and `ctx.code`; an ordinary deadline timeout remains separate. |
| JWT signing secret          | Use generated key material: at least 32 characters and 12 distinct characters. Length alone does not admit a repeated-character placeholder. Every password-auth factory checks this at construction.                                                                                          |
| Refresh credential TTL      | `refreshTtlSec` defaults to 30 days and slides on rotation, capped by the original device session's `refreshAbsoluteTtlSec` (default 90 days, set on `passwordLogin`). Both accept positive integer seconds.                                                                                   |

<!-- credential-defaults:end -->

The signing secret must come from the environment or a secret store. A literal
in source is a lint error, and the operations carry a boot-time cross-check: the
resource, schema, and column names you passed above are matched against the
declared model, so a rename that breaks the login fails at boot, not at 3 a.m.

## 8. Feature tour

Turn machinery on with `features` (and a few top-level keys). Lifecycle flags
(`softDelete`, `expiry`, `temporal`, and `immutable: { rectifiable: true }`)
also change **which rows** a read returns — you do not have to name `deleted_at`
/ `expires_at` / `valid_from` for that filter to run. A new _column_ reaches a
response only if you name it in that route's `columns` (§2). A row marked
_(top-level)_ is a `defineResource` key, not a `features:{}` flag — putting it
inside `features` is `unknown feature` and names the move:

| Feature               | What it adds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timestamps`          | `created_at` / `updated_at` — stored columns; they reach a response only if you name them in a read route's `columns` (§2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `scope`               | row-scoping: a scope-key column, stamped on write and conjoined on read                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `softDelete`          | `deleted_at`; delete becomes soft, and reads exclude deleted rows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `audit` (+ `onRow`)   | an audit trail for meaningful audited changes, masking the `sensitive` and `encrypted` fields. Declaring it REQUIRES declaring `sensitive` — `sensitive: []` is the "no PII here" answer, and nothing else masks the diff. `audit: { fields, snapshot }` records only those columns, and `snapshot: true` also stores the masked before/after row — `id` and your declared columns, never a blind index or a framework stamp                                                                                                                                                                                                                                                                                                                                                             |
| `sequence`            | a per-resource minted counter column, such as `invoiceNo`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `expiry`              | `expires_at` and read exclusion; an asynchronous purge unless you set `purge: false`; with `purge: false` a read-model sink over it resyncs hourly (`<source>:readmodel-resync`), so the scheduler must run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `temporal`            | `valid_from` / `valid_to` effective-dating plus `asOf` reads (`find` / `findOrFail` / `exists` / `search` take `{ asOf? }`); `{ noOverlap: [cols] }` adds a GiST EXCLUDE over those keys — partial on `deleted_at IS NULL` when softDelete or rectifiable hides non-live rows; a read-model sink over it resyncs hourly (`<source>:readmodel-resync`), so the scheduler must run                                                                                                                                                                                                                                                                                                                                                                                                         |
| `versioning`          | an optimistic-lock `version`. `update`, `delete` and a `tree` resource's `move` all require the version you read — `findForUpdate(id)` locks the row and hands it to you; over HTTP, send `If-Match` on the PATCH and the DELETE                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `immutable`           | append-only, whole-resource or field-level set-once; `{ tamperEvident: true }` adds an HMAC-SHA-256 hash chain; `{ rectifiable: true }` adds `ctx.data.<r>.rectify` (GDPR Art. 16) — a correction append that stamps `deleted_at` on the superseded head so default reads hide it; its owned children and tree children move to the corrected head and its rollups recompute, so an owned child that is itself immutable or `tamperEvident` is refused at boot (`rectify/child-immutable`)                                                                                                                                                                                                                                                                                               |
| `singleton`           | exactly one row, per scope or per app. A versioned singleton's `ctx.config.<name>.replace(patch, row.version)` requires the value from `getOrSeedConfig()`; a stale token is a `conflict`, not a blind full-row write.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `tree`                | a self-referential hierarchy (`parent_id`); re-parent with `move(id, parentId)`, which also takes the version you read, `move(id, parentId, row.version)`, when the resource is versioned; `create`, `update` and `move` need a live, in-scope parent (a foreign, soft-deleted, or superseded one is `notFound`), `depth` counts only ancestors visible through the same read stack, and `updateWhere` refuses a parent change — use `updateMany` or `move`                                                                                                                                                                                                                                                                                                                              |
| `treeClosure`         | a closure table; needs `tree` as well (`treeclosure/needs-tree` without it). Turning it on for a tree that already has rows fills the closure from `parent_id`: the migration `generate` writes carries the backfill, and a schema push runs it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `unique: [[...]]`     | _(top-level)_ unique indexes, scope-folded when the resource is scoped; under softDelete or `immutable: { rectifiable: true }` the index is partial (`WHERE deleted_at IS NULL`) so a tombstone / superseded key does not lock the live set forever                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `i18n: [...]`         | _(top-level)_ a per-field translation sidecar (`ctx.i18n.resolve`; the field-level mark is `translatable()`). A translation of an immutable or set-once field is set once per locale (`ctx.i18n.set` answers `conflict` for a different value; `rectify` lets a corrected field take fresh ones), and a `tamperEvident` resource's translations join its hash chain                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `encrypted: [...]`    | _(top-level)_ at-rest envelope encryption — one fresh data key shared by the encrypted values in each row write, wrapped once under an app key or your KMS. Each value has its own IV and cell-position authentication; older per-value-key envelopes remain readable. A read decrypts its whole batch or fails: one corrupted envelope or failed key unwrap fails the entire `list`, `find` or `search`, so a damaged row never passes as missing; `hazelnut rotate-key` isolates damaged rows one by one and names them                                                                                                                                                                                                                                                                |
| `sensitive: [...]`    | _(top-level)_ **the door decides the shape, and the three are not the same**: audit diffs, `ctx.emit` / `ctx.queue` payloads (masked against every resource's `sensitive` and `encrypted` names, whatever `aggregateType` the event carries) and matching `ctx.log` attrs apply `mask` (`****` / `***-1234`) — MASKED; a workflow step that returns such a field is refused (`workflow/step-result-sensitive`) — return the id and re-read it; DROPPED from an HTTP CRUD read; ABSENT from an MCP CRUD read, which never put the key in `columns` at all. A custom-op return that still names the field is `[redacted]` on MCP and dropped on HTTP. Framework tracing carries no declared field values by any of those routes — a deployment's own spans are its own disclosure boundary |
| `i18nFallback: [...]` | _(top-level)_ the resolution order `ctx.i18n.resolve` walks after the requested locale — app-declared, never a framework default                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `vector: {...}`       | _(top-level)_ a pgvector embedding column, an HNSW index, and staleness shadows. `source` is a string field; an explicit `model` must equal the injected provider id, while omitted `model` uses that provider id as authoritative. Nearest-neighbour reads are the repo helper `semanticSearch` (you pass a pre-embedded query vector) — not HTTP QUERY, not `ctx.data`                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `searchable: [...]`   | _(top-level)_ native Postgres full-text search (tsvector + GIN). HTTP QUERY and curated MCP `list` accept `search`; explicitly exposed HTTP/MCP count accepts it too. Every searchable field must also appear in `http.list` `columns` (`searchable/projected`), and none may be `sensitive` (`sensitive/not-searchable`) or `encrypted` (`encrypted/not-searchable`): one index answers for all of them, so a hidden one could be probed word by word. The stored vector and the query both use the `english` configuration; the database default is not consulted. A caller's `search` text is matched as words, not as tsquery operators.                                                                                                                                             |
| `rollups: {...}`      | _(top-level)_ maintained aggregates over child rows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `transitions: {...}`  | _(top-level)_ a status state machine; `status` moves only along a declared transition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `idempotency`         | opt-in CRUD replay with a dedicated `crudIdempotencySecret`; an authenticated caller may send an idempotency key; custom operations keep their own `idempotent` decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

### Choosing an object card

Use these forms when a boolean or field list cannot express your decision. These
are declaration cards, not extra runtime knobs.

<!-- feature-object-cards:begin -->

| Card                                     | What to write / what changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features.timestamps` / `features.onRow` | `true` enables both provenance halves; `{ created: true }` or `{ updated: true }` enables only that half. Omitted object keys are off; an object enabling neither refuses. `onRow` stamps actor provenance, not timestamps, and is an `audit` sub-feature: declare it with `audit`, since `onRow` alone fails the `onrow/needs-audit` rule.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `features.expiry.after`                  | `{ after: "7d" }` computes `expires_at` for you and rejects caller overrides. Use a positive integer followed by `s`, `m`, `h`, `d`, or `w`. Without `after` (including `expiry: true`), expiry is per-row and caller-writable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `features.expiry.purge`                  | Purge defaults on, hourly at cron `0 * * * *`. `{ purge: { schedule: "0 3 * * *" } }` changes that cron; `{ purge: false }` filters expired rows without reaping them. Keep the scheduler running. On Postgres a tick reaps in transactions of 500 rows and stops starting batches after 30 seconds; an active batch completes, and a larger backlog drains over later ticks.                                                                                                                                                                                                                                                                                                                                                                   |
| `features.tree`                          | `true` means `onParentDelete: "restrict"`; the object accepts `"restrict"`, `"cascade"`, or `"set-null"`. The latter reparents children to roots. `parentField` is accepted but inert: the column is always `parent_id`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `features.sequence`                      | Use an object, never `true`: `{ field: "invoiceNo", strategy: "locked-row", prefix: "INV-{YYYY}-", pad: 4, start: 1 }`. `field` defaults to `seq`, `strategy` to `locked-row`, and the first number to 1. `scope` partitions the counter by a column. On a `scope:true` resource each scope keeps its own counters, with or without `scope`; any other resource omitting it has one global counter. `prefix` supports `{YYYY}`, `{YY}`, `{MM}`; `pad` zero-pads. `native-sequence` is DB-allocated and can have gaps; it refuses `prefix`/`pad`. An unformatted locked-row column is integer, so `start` must be from -2147483648 to 2147483647 (`sequence/integer-range`); `prefix` or `pad` stores text, and `native-sequence` stores bigint. |
| `features.immutable.fields`              | `{ fields: ["issuedAt"] }` makes just those fields set-once while retaining other updates/deletes; `immutable: true` makes the whole resource append-only. Add `tamperEvident` or `rectifiable` only when that separate posture is wanted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `unique`                                 | `[["code"]]` is full uniqueness; `[{ cols: ["code"], where: { active: true } }]` is a partial unique index. Its predicate must restrict local, non-encrypted fields: no relational `exists`, foreign column, `all()` or `none()` (`unique/partial-predicate-local`). Scope and the deleted_at predicate is still conjoined; expiry/temporal-invisible rows keep their keys.                                                                                                                                                                                                                                                                                                                                                                     |
| `encrypted`                              | `["ssn"]` seals values; `{ fields: ["ssn"], equality: ["ssn"] }` also creates `ssn_bidx`. Equality queries and unique constraints use this keyed blind index, revealing equality/frequency, not plaintext. Wire a KMS with equality MACs. Any other comparison on an encrypted field — another operator, a field outside `equality`, a `rowPolicy` or a view `where` — throws `encrypted/where-ciphertext` rather than matching nothing. `table` and `key` are accepted but inert, not storage or per-tenant key selectors.                                                                                                                                                                                                                     |
| `sensitive`                              | `["phone"]` uses full `****` masks; `{ fields: ["phone"], mask: "partial" }` opts into `***-` plus the last four characters. Payload redaction unions sensitive/encrypted names across all resources; a collision uses full masks unless every declaring resource chose partial. This mask choice never widens a read projection.                                                                                                                                                                                                                                                                                                                                                                                                               |
| `id`                                     | Set `id: "uuidv7"`, `"uuidv4"`, or `"serial"` on the app or resource; resource wins, then app, then default `uuidv7`. UUIDv7 is app-minted; UUIDv4 and serial are DB-allocated and read back with `RETURNING`. Encrypted/file resources require app-minted IDs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `money(p, s)`                            | Import from `hazelnut/schema`: `money()` defaults to `numeric(12,2)` and validates a decimal string, not a JavaScript number; the field is typed `string`. It allows up to `p-s` integer digits and `s` fractional digits; `money(p, 0)` forbids fractions. Send `"10.50"`, not `10.5`.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

For `native-sequence`, a partitioned counter uses a short independent database
connection for each allocation. Budget that extra connection alongside the op
pool; the counter lock is released before the operation finishes, and rollback
burns its number. PGlite uses the current transaction and can reuse a
rolled-back number. When upgrading an existing partitioned native counter, stop
older writers before starting the new version: the first allocation continues
past the maximum already stored in that partition. An unpartitioned native
counter continues to use its PostgreSQL sequence.

The bundled Postgres adapter uses short independent connections for expiry purge
batches, including with a one-connection application pool. Custom pooled
adapters need `Db.independentTransaction` for this guarantee; the fallback uses
the pool's transaction method and needs a free slot. Budget one extra connection
for each active purge. A completed batch stays committed if the cron callback
later fails; retrying that tick resumes remaining rows. PGlite keeps its
single-connection transaction fallback.

A non-concurrent adapter, including PGlite, reaps one bounded batch of at most
500 rows in its current transaction per tick. It does not scan the entire
overdue backlog or start another root transaction from an owned cron handle.

<!-- feature-object-cards:end -->

Adding encryption to existing plaintext requires the
[seal-forward migration procedure](./encrypted-migration.md). Generate and apply
refuse a type cast or a column rename into a declared encrypted field because
neither operation seals the bytes under that field identity.

Locale input must have well-formed BCP-47 syntax. Surrounding whitespace and
underscore convenience are still normalized with the established key casing;
valid existing keys and stored rows are not rewritten. `ctx.i18n.resolve` walks
the requested locale followed by `i18nFallback`, independently per field. A
present empty string wins; it is not missing data to fall through. Empty or
whitespace-only locale input refuses validation. This is not IANA registry
validation or preferred-alias canonicalization: `iw` and `he` remain distinct
keys. Audit and manually repair malformed old keys before upgrading; new writes
and resolves reject them rather than silently merging data.

A bare resource name is the one in the caller's module. The same name in two
modules is refused unless the call is module-bound, so it cannot translate the
other module's row.

`ctx.i18n.set` validates the complete translation patch and returns the visible
row with its transformed locale overlay and declared fallback, rather than the
untranslated base. It changes the sidecar without renewing the base row's
version or timestamps. A later `resolve` rereads current data; an omitted field
does not unset a translation.

`transitions` does **not** mint a generic HTTP or MCP transition verb. State
movement is domain meaning: write a named custom operation, give that operation
its normal policy and explicit HTTP/MCP curation, then call
`ctx.transition(...)` inside it. An HTTP/MCP create may omit `status` or name
only the declared initial status. Inside custom operations, `ctx.data.create()`
and `createMany()` must omit `status` entirely, even the initial value; the
create plan materializes its explicit literal database default before
validation. Declare the entry as
`dbDefault(z.enum(["draft", "published"]).default("draft"), "draft")`; an
unmarked `.default("draft")` supplies application input but cannot establish an
FSM entry. Later state changes go only through `ctx.transition(...)`, never a
CRUD patch. A hidden, deleted, wrong-scope, or closed/future temporal transition
target is the ordinary `notFound` result, not evidence that a row exists for a
different caller. Declare the generated `<module>.<resource>.transitioned` topic
in the owning module's `emits` (or the flat app's app-level `emits`); otherwise
`createApp` refuses at boot with `transition/topic-declared`.

An edge may be an object instead of a status name:
`pending: [{ to: "approved", guard: (row) => row.holdReason !== "compliance", onEnter: (row, h) => … }]`.
`guard` returning `false` or throwing refuses the transition with `business`;
`onExit` and `onEnter` run after the status change, in its transaction. All
three receive the row as your schema describes it — `id` and your declared
fields, with `encrypted` fields already decrypted (so a guard on an encrypted
field checks its real value) and no password hash or framework column. The guard
sees the current `status`; `onExit` and `onEnter` see the new one. A resource
with `encrypted` fields needs a KMS bound for such an edge; without one the
transition refuses before calling the guard.

The FSM's `status` stays a plaintext enum. Declaring `encrypted: ["status"]` on
the same resource refuses at boot because the transition compare-and-swap needs
the declared state names, not an opaque encrypted value.

### Expiry storage posture

Enabling `expiry.after` on existing rows is a migration with a writer fence.
Quiesce every writer, relay, job and purge process, and drain old replicas until
apply finishes. The automatic historical backfill uses the trusted non-null
`created_at` timestamptz plus the declared duration; missing or untrusted birth
data refuses and needs an explicit reviewed deadline backfill. Old rows may
already be expired and eligible for the next purge, so review affected counts
before restarting work. Changing an existing `after` duration changes future
defaults only; it does not retime existing deadlines.

The expiry job follows the resource's ordinary delete semantics. Combining
`expiry` with `softDelete` therefore stamps `deleted_at`: it keeps the row on
disk (and, for a `file()` field, its off-box bytes). Normal reads and writes
still hide an expired row: `update`, `delete`, `move`, `rectify` and
`ctx.transition` answer `notFound` and write nothing. A restore without valid
renewal also returns `notFound`. With `expiry: { after }` the window cannot be
extended, so the row cannot be brought back through the framework. With
caller-writable `expiry: true`, extend a live row's `expires_at` before it
passes, or explicitly renew a tombstone to a future deadline or null inside the
guarded `restore(id, { expires_at })` call. That restore retains its normal
scope, owner, parent and supersession checks. Keeping the row alone does not
make it live or authorize recovery. That soft-purge path is not a
storage-reclamation policy. Use `purge: false` when filtering alone is wanted;
use expiry **without** `softDelete` only when the declared retention policy
permits hard deletion. That hard-delete path enqueues durable file GC for any
attached blobs.

### Tamper format cutover

Integrity checks read the complete base and translation histories into memory
and recompute their MACs. Time and memory grow with that history. A
tamper-evident `rectify` takes the base append lock before this walk, so base
appends wait until its verification and correction finish. PGlite also queues
other operations on that engine. Measure correction latency and memory on a
representative retained history before relying on interactive corrections. A SQL
statement timeout does not bound the JavaScript MAC work; an HTTP timeout does
not by itself stop that walk. An external checkpoint witnesses a prefix; it does
not make verification incremental.

For an existing ledger, generate, review and apply a migration adding the
`chain_seq` btree on both the base table and any translation sidecar. New schema
creation includes them. These ordinary index builds can block writes; schedule
the migration accordingly. The indexes accelerate predecessor lookups and do not
rewrite digests or reduce the full integrity walk to an indexed check.

A manifest-bearing tamper chain signs the stored column manifest together with
each row's bytes, chain position and predecessor. Supersession and lifecycle
markers are authenticated; a correction extends history rather than rewriting
the old hash. Later nullable/default columns do not retroactively change an
older manifest. Missing or changed committed columns require a reviewed
schema/history migration. Keep an expected checkpoint outside the database when
you need to detect a removed suffix; checking only the stored links cannot prove
it exists.

Every tamper ledger written before 0.70.0 is an older format, including 0.69.0
`v2:<64hex>` digests. The `v2` label was reused: the 0.70.0-and-later shape is
`v2:<base64url-manifest>:<64hex-manifest-MAC>:<64hex-row-MAC>`. Matching the
prefix alone is not compatibility or authenticity. Earlier `v1:` and unprefixed
digests are older formats too.

New appends use typed `v3:` manifests and separate signing domains. They
preserve native scalar precision, date eras and array dimensions, lower bounds
and NULL positions across display-setting changes. Keep `client_encoding=UTF8`;
append and verification explicitly refuse other session encodings. Unsupported
selected storage types refuse instead of silently signing display text. Ordinary
added columns do not reinterpret old manifests.

A valid manifest-bearing v2 prefix can remain before new v3 rows. In each base
or translation chain, verification reports `tamper/chain-version` if a v2 row
appears after a verified v3 row. Preserve the original records for
reconciliation. Before upgrading, pause writers and verify the old history with
its retained schema, keys, original display settings and external witness.
Retain that profile for v2 verification: IntervalStyle, extra_float_digits and
other old text-output choices were not recorded by the old signature. Do not try
alternative settings after a mismatch until one passes. V2 did not distinguish
AD from BC in its date and timestamp projection; later v3 appends cannot certify
that missing historical distinction. V2 business columns with prototype names
such as `toString`, `constructor` or `valueOf` were omitted from their row MAC
and now refuse with `tamper/legacy-coverage`; preserve evidence and use the
reviewed fresh-ledger cutover below. Do not re-sign those rows to manufacture
historical coverage.

For a supported v2 history, update the application's generated immutable guards
through its reviewed migration, check history before enabling writes, then allow
v3 appends and corrections without changing old hashes. The new guard uses a
separate function identity so other applications' old installed triggers retain
their contract. Keep old migration files unchanged; their exact generated guard
body remains recognized by migration safety checks. Old tools cannot certify v3
rows, so stop old writers before enabling new writes and include this limit in
any rollback plan.

For unsupported or under-attested history, pause all writers, relays and jobs
before allowing new-format writes. Boot and migration do not scan or re-sign
existing tamper history, and an append does not first check the historical
chain. A new row can therefore link to an old unsupported tail; a successful
`201` is not history validation. Use a reviewed operator cutover, not an
in-place digest rewrite:

1. Retain a read-only archive of the original ledger, translation sidecars and
   schema, the original core/tool pin, historical signing-key access and
   existing external anchor receipts. Keep the original schema/resource names
   and KMS context available to that tool: renaming them can change its MAC
   purpose.
2. Check the original history with its matching old tool and retained keys.
   Compare each actually witnessed prefix with its retained anchor receipt;
   record the archive and counts, and any unwitnessed suffix. Do not assume the
   terminal digest was anchored or invent a missing prior witness.
3. Establish a separate empty physical ledger with a distinct declared identity
   under the new code. Plan the application's ID, foreign-key and reference
   cutover explicitly. New opening entries start a fresh genesis; do not replace
   old digests or disable immutable guards to make old history appear newly
   authenticated.
4. Check the new chain, then retain its root/checkpoint in an independently
   controlled external witness. Keep a cutover record linking the old archive
   and observed terminal digest to the new ledger/genesis and anchor. Reconcile
   application references before resuming writers. A fresh signature does not
   certify the old history retroactively.

If writes already linked an unsupported old format to new rows, pause and
archive the whole mixed history before reconciliation. The old checker cannot
certify the whole mixed-format archive; retain segment/checker limits and any
unwitnessed suffix. Do not discard its old prefix or rehash it into an apparent
continuous chain. No automatic converter or boot/migration warning is promised
by this procedure.

A sealed AES-GCM value uses a fresh 12-byte (96-bit) IV. A manifest-bearing
tamper chain covers an encrypted cell's IV and ciphertext, not `key_id` or
`wrapped_dek`: rewrapping the same data key does not break the chain; replacing
the value does. Malformed envelopes are hashed as their raw bytes so chain
verification reports a mismatch instead of throwing. This is coverage of stored
values, not a promise that every key-management metadata edit is signed.

For a tamper-evident resource, `chainRoot(db, model)` from `hazelnut/crypto`
returns the latest committed chain hash by chain sequence, or `null` for an
empty chain. Use `chainCheckpoint` when the base and translation chain counts
and roots are needed. Send a non-null root to an `AnchorSink` with
`await sink.anchor(rootHash)`. `noopAnchorSink` returns a receipt but stores no
external evidence. `fileAnchorSink(path)` appends newline-delimited
`{rootHash,at}` records and needs write permission for that file; an attacker
with disk access can rewrite it. Use an independently controlled append-only
witness when detecting a whole-chain rewrite by an administrator matters.

`file()`, `translatable()`, `money()`, `password()`, and
`dbType("numeric(p,s)")` are **field helpers** used inside `schema` — import
them from `hazelnut/schema`, for example `z.object({ doc: file() })` — not
`features` keys. `dbType` pins the native Postgres column type (`numeric(p,s)`,
`inet`, `point`) instead of hand-editing a migration.

Apply `dbType` before or after nullable, optional and default wrappers; the
outermost annotation selects the storage type without changing Zod validation.
For example, `dbType(z.string().nullable(), "char(3)")` and
`dbType(z.string(), "char(3)").nullable()` both mint nullable `char(3)`. Older
releases ignored annotations on the wrapper itself. Before upgrading an existing
database that uses that spelling, inspect its actual column types and run
`hazelnut migrate ./app.ts drift`; review a generated migration before applying
it. Existing text values may not fit the intended native type. Do not push a
schema or cast production data blindly; this correction does not convert stored
data automatically.

Migration generation preserves native array types such as `date[]` and
`numeric(12,2)[][]`. Before upgrading an existing application using native
arrays, inspect its generated SQL and live column types: older generation could
write a scalar column. Generation now authors the forward scalar/array type
change against that history; review its data conversion before applying it. It
does not choose a `USING` expression. Never rewrite already-applied history.
Scalar `bytea` generation is also repaired. Schema checks treat `time`/`timetz`
as PostgreSQL's equivalent long names while keeping precision and
scalar-versus-array differences visible.

Write a `dbType()` field as a string in the column type's own text form — in
TypeScript, `"\\x616263"` for `bytea`, `"{10.0.0.1,10.0.0.2}"` for `inet[]` —
and filter on it the same way. Postgres parses that string with the type's own
input, so the stored value is the one `'\x616263'::bytea` would give you. Read
the row back and you get what Postgres returns for the native type: a `bytea`
field is a `Uint8Array`, an array field is a JavaScript array, and your row type
says so. Every other native type (`numeric`, `inet`, `point`, `date`, `time`,
`timetz`, `timestamp`, …) reads as a string — the PostgreSQL text, not a `Date`.
A `z.date()` or `z.iso.datetime()` column is `timestamptz` and still reads as a
`Date`; that type is not this seam. A served app or raw router refuses a
`dbType(..., "timestamptz")` declaration at startup, including precision and
array forms. Use `z.date()` or `z.iso.datetime()` instead. Anywhere a `bytea`
value becomes JSON — HTTP and MCP responses, push frames, task and workflow
results, audit entries, read-model projections, event payloads, list cursors —
it is `\x` + hex (`"\\x616263"` in the JSON), which you can send straight back
in a write.

The native adapters own the instant codec. `postgresDb(sql)` selects ISO
DateStyle output for future pool connections and dedicated short connections,
while retaining an explicitly configured input date order. Adapt the client
before its first connection. An already-connected non-ISO session, or a later
manual DateStyle change, refuses instant reads with `db/timestamptz-format`
instead of returning an invalid or misinterpreted Date. Reconnect with ISO
output, or restore ISO on each affected held session. `pgliteDb(pg)` selects ISO
once before its first adapter operation; it does not add a SET to every query.
ISO instants retain historical second-resolution timezone offsets and extended
years within the JavaScript Date range. A response may spell a year past 9999
with a leading `+` and six digits; that same text is accepted on the next write
and as a temporal `asOf`. PostgreSQL can show a local BC timestamp for an AD UTC
instant in a western session timezone; the codec interprets that era and accepts
it when the UTC instant is within range. Infinity, actual BC UTC instants and
out-of-range instants refuse explicitly. Framework writes to these columns that
resolve before AD year one are refused with `native/instant-range`. Custom Db
implementations must supply their own correct native codec.

`postgresDb(sql)` sets `search_path` to `public` for each new connection, before
that connection opens. Framework tables are created and read in `public` when
the login role has its own schema first and when the caller supplied another
path. Schema apply sets `search_path` to `public` on the schema transaction, so
`_audit`, `_outbox` and the other framework tables match the `public` triggers
that protect them. The first use of a live PostgreSQL client, and schema apply,
read `server_encoding` and refuse any other encoding with `db/server-encoding`.
Concurrent calls share the startup check. If it fails, the next call checks
again on the same adapter. After it succeeds, the adapter reuses the result.
Adapt the client before it opens a connection. An already-open pool keeps the
path it opened with until those sessions reconnect.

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

PGlite also decodes extension arrays such as `citext[]` and `ltree[]` when
extensions are created after the adapter starts. The first result containing an
unrecognized type OID adds one batched catalog read on the same connection or
active transaction/savepoint; later results reuse that adapter's cached type
metadata. The caller's SQL runs once. Caller extension parsers keep priority;
the framework's decimal-text `int8` and native calendar/instant codecs remain
authoritative; the adapter does not replace the caller's parser table. Root
operations on one PGlite engine remain serialized while this lookup completes,
including across multiple adapters.

The pinned PGlite dependency has an unresolved limitation in its generated array
parsers for registered scalar types. A scalar parser that throws or starts
nested array parsing can corrupt shared parser state, so later valid array reads
can fail or decode incorrectly. Hazelnut finishes tokenizing before calling
element parsers on its own native and lazy extension paths; that repair does not
cover PGlite's registered handlers. Existing parser functions retain their
identity and explicit array parsers keep priority. Recovery from this dependency
defect is not guaranteed.

A `z.bigint()` field is a Postgres `bigint`, and `ctx.data` hands it to you as a
JavaScript `bigint` on every read: `find`, `list`, `listPage`, graph rows,
`search`, tree walks, `ctx.config`, and the row a transition guard sees. A
`sum`, `min` or `max` rollup over it is a `bigint` too. Every other `bigint`
column reads as its decimal string, on Postgres and PGlite alike: a `serial` id,
a foreign key to a serial parent, a sequence number, and anything you select
yourself through `ctx.query`. JSON has no bigint, so a `z.bigint()` value
crosses every JSON door as its decimal string in both directions. Responses
carry `"9007199254740993"`. Writes, op inputs, list filters, task inputs and
event payloads accept that string back. A JSON number is refused, because it
cannot hold every `bigint`. OpenAPI and MCP describe the field as a string with
the pattern `^-?[0-9]+$`. A workflow step that returns a `bigint` replays it as
that string. `ctx.step` hands back the journaled JSON on the first run as well
as on resume, so a valid `Date` comes back as an ISO string and an invalid date
as `null`. Object keys come back in the journal's order both times, not in the
order the callback returned them. Its return type is `unknown`: validate it with
your output schema, for example
`z.string().parse(await ctx.step("timestamp", () => new Date()))`, then use
`new Date(value)` when the next step needs a `Date`. Validate object results
too, even when the callback returns a JSON-only object. An `undefined` result is
`null`; undefined object properties are omitted and undefined array elements
become `null`. A custom JSON hook can change the result shape, and serialization
errors fail the step.

### Tree parent writes {#tree-parent-writes}

A tree parent must be in the caller's scope, live, and visible under the
resource's `rowPolicy`. `ctx.data.<tree>.create`, `update`, `move`, and
`restore` keep that check on the same `Result` rail as every other data verb: a
foreign-scope or soft-deleted parent is `err("notFound")`, and a
rowPolicy-hidden or superseded rectifiable parent is the same indistinguishable
`err("notFound")`, so it does not reveal whether the excluded parent exists. The
node being re-parented is the same: a target this caller cannot read is
`notFound`, not a cycle `conflict`. A cycle is `err("conflict")` only when that
target is already visible. A closed or future temporal window is hidden from a
default read, so `move` does not re-parent that node. A parent outside the
current window stays a legal parent when `rowPolicy` admits the row. An owned
child uses that same parent rule. Soft-deleted, expired, superseded,
foreign-scope, and rowPolicy-hidden parents stay `notFound`. Use `move` when the
only change is a tree parent.

`updateWhere` refuses every patch to a tree's `parent_id`, and a patch to an
owned-child parent reference when its parent hides via `deleted_at` (soft-delete
or rectifiable supersession). A set-based statement cannot apply the per-row
scope, parent-liveness, cycle, and closure-table work. Use `updateMany` for a
bounded by-id batch, or `move` for tree re-parenting.

`deleteWhere` is also unavailable for a tree, a parent with reverse `onDelete`
work, or a delete that must maintain native foreign-key effects or enqueue
projection, vector, file, or rollup work: its one SQL statement cannot run that
per-row work. Use `deleteMany` instead. The trusted raw `deleteWhere` retains
its `all()` defaults and refuses native foreign-key maintenance; use per-row
`remove` with a transaction-capable handle or savepoint.

A `file()` field that the HTTP `find` door serializes — listed in
`http.find.columns` and not `sensitive` — also mounts
`GET /<plural>/:id/:field/url`; a file field `find` leaves out has no URL. That
mint returns `{ url, ttl }` behind the same read gate as `find`. Omitted `?ttl=`
means 300 seconds. A finite positive value is floored to whole seconds and kept
between 1 and 3600; absent, malformed, zero or negative values use 300. Follow
the minted URL for the bytes — `localDriver` serves them at `GET <serveBase>/*`
with a signed `exp=`/`sig=` pair: the expiry cannot be extended, and the bytes
route re-runs the same `find` gate (a leaked URL is not a capability token; only
expiry plus authorization). Several processes serving one directory pass the
same `localDriver({ secret })` (32+ characters) so each honours the others'
URLs; without it each process signs with its own key. An off-box driver mints a
store-origin URL and honours the TTL there — many cloud stores sign that URL,
but the Port only requires a TTL-bounded string, not a signature contract. For
upload, use `POST /<plural>/:id/:field/upload-url`, MCP `file_upload_grant`, or
client `fileUploadGrant`. These require trusted update permission, the complete
find gate and the projected file field. The driver must support atomic
conditional creation; local PUT signatures bind the method and existing bytes
cannot be overwritten.

For replacement without exposing a pointer to missing bytes, use
`POST /<plural>/:id/:field/stages` to issue an intent, `PUT` its `/stages/<id>`
path with JSON `{ "bytes": "<base64>" }`, then `POST` the same path's
`/finalize`. MCP uses `file_stage`, `file_stage_upload` and
`file_stage_finalize`; the typed client uses `fileStage`, `fileStageUpload` and
`fileStageFinalize`. Declare the HTTP update door or curated MCP update tool as
well as find; a read-only resource does not gain a staging write door. The
decoded upload limit is 524,288 bytes. A field can set
`file({ maxBytes: 100_000, contentTypes: ["image/png"], inspect: (bytes) => ... })`
to limit the decoded size, require an exact lowercase `contentType` and inspect
the actual bytes. `contentType` is client-supplied metadata, not proof of
format; use `inspect` when the content itself must be checked. The framework
checks the current policy on upload and again before finalize; inspection at
finalize requires the storage driver's streaming `get` capability. Constrained
fields must use staged upload: direct upload grants cannot enforce their policy.
Existing objects and writes outside Hazelnut are not retroactively inspected.
Previously issued off-box direct grants remain usable until their provider-side
expiry; allow those grants to expire before relying on a newly deployed policy.
Each step rechecks update permission and row visibility. Finalize refuses a
changed pointer or version, or a recreated global singleton, and a successful
result can be retried for seven days. The old pointer stays in place until
finalize commits. Staging refuses a storage driver that cannot fence a late
upload after expiry; the non-Windows local driver implements this using
permanent tombstones, which consume filesystem entries. Off-box drivers must
implement the staged capability and its retirement fence explicitly.

After `rectify()`, an unchanged file keeps its original key and bytes. The local
bytes door validates the key's same-field, same-scope supersession chain and
authorizes the current head without exposing the old rows. Read URL minting
keeps its stored-key behavior; copying a key onto another row does not confer
the canonical head's read permission. For a file whose bytes were never
uploaded, request the first conditional PUT using the verified head's id; a
copied/nonlineage key remains a conflict. Local PUT rechecks the head before and
after writing. No blob relocation or schema migration is needed; longer
correction chains add lookup work. Existing WORM and GC rules remain. See
[the file door map](./door-map.md#files-streaming-and-upload-handover) for the
transport and retention boundaries.

### rollups — aggregates that are already there

When you add rollups to a populated parent, generate and apply the migration
before serving the upgraded code. The migration fills the new columns from
existing children. Fence child writes, including relays and scheduled jobs, from
the backfill until every old replica is drained: an old writer does not maintain
the new aggregate columns.

A rollup is a **maintained column on the parent**, re-stamped inside the child's
own write transaction. It is not a query-time aggregate: reading it costs one
column; write-path aggregate maintenance runs in that same transaction.
Time-driven membership is different: a `temporal` child or an `expiry` child
with `purge: false` can cease to be live without a write. The enabled scheduler
recomputes its parents at minute zero each hour through `<child>:rollup-resync`,
so the stored aggregate can lag those transitions until that job runs; changing
a validity window can also leave the stored count awaiting resync. An expiry
child with `purge: true` instead updates the rollup when the purge job removes
it. Keep the scheduler running; a stopped or failing job provides no freshness
bound. These rollup jobs are separate from `<source>:readmodel-resync`.

If you use the low-level repository helpers directly and a parent rollup feeds a
read model, the child write or rollup maintenance needs a transaction root or a
native savepoint on the caller's transaction. Without one, the helper refuses
before writing; this prevents a caught enqueue failure from leaving only part of
the change. Custom adapters that previously supplied a bare transaction handle
need to expose the driver's savepoint or run the helper on their declared
transaction root. The rollup-resync scheduler has the same requirement for
parents with read-model projections. An ordinary rollup without such a
projection keeps its existing behavior.

<!-- @conformance:resource -->

```ts
// basket.resource.ts
import { defineResource } from "hazelnut";
import { avg, count, hasMany, max, min, sum } from "hazelnut/query";
import { z } from "zod";

export const basketItem = defineResource({
  features: { versioning: false },
  name: "basket_item",
  schema: z.object({ price: z.number().int() }),
});

export const basket = defineResource({
  features: { versioning: false },
  name: "basket",
  schema: z.object({ label: z.string() }),
  owns: { items: hasMany(basketItem) },
  rollups: {
    item_count: count(basketItem), // how many children
    total: sum(basketItem, "price"), // over a child column
    average: avg(basketItem, "price"),
    cheapest: min(basketItem, "price"),
    dearest: max(basketItem, "price"),
  },
});
```

You get five extra columns on `basket`, each named by the key you chose, each on
the read face — `row.total` is a `number`, no join and no second query.

Two facts decide which helper you want:

- **`count` and `sum` are never null**, and an empty child set reads `0`.
- **`avg`, `min` and `max` can be `null`**, and an empty child set reads `null`.
  Removing the last child resets the column rather than leaving a stale value or
  fabricating a `0` that means "no data" and "zero" at once.

The column has the child field's storage type: an integer field sums into an
integer column, a `z.number()` field into `double precision`, a `bigint` field
into `bigint`, and a `numeric(p,s)` field into `numeric` (its `min`/`max` keep
`numeric(p,s)`). A rollup over a `numeric` field reads the way that field reads:
`sum`, `min` and `max` over a `money()` field are strings, like the field.
`count` is always an integer and `avg` always `double precision`, so both read
as `number`.

`rollups` is a **top-level key**, a sibling of `schema` — not a `features`
entry. So is `unique`. Putting either inside `features: {}` is a loud boot
refusal that names the key.

## 9. Events & async

`ctx.emit` and `ctx.queue` write to a **Postgres transactional outbox** inside
the operation's transaction, so there is no dual-write gap. The row carries the
operation's own scope and trace: a message that names a `scope` or
`traceContext` of its own is refused, so a subscriber always runs in the scope
that produced the event. A **relay** drains it to `defineSubscriber` and
`defineWorker` handlers with retry and error classification. Delivery of
**external effects** (a webhook POST, an email, a storage delete) is
**at-least-once**: the `_processed` claim fences concurrent double-run per
consumer. A crash after the side effect and before the claim lands can run the
handler again. A redrive assigns a fresh delivery ID, and restoring an older
backup can also re-deliver a message with its original ID. Use a stable business
key to make the sink idempotent across retries and redrives. Follow the
[database restore rehearsal](./DEPLOY.md#rehearse-a-database-restore) before
resuming the relay.

Each subscriber or worker keeps its own retry count and deadline across
replicas. A failed database handler rolls back its savepoint; the relay records
the failure and next due time before releasing its claim. A peer that already
polled the row rechecks that deadline before running it, so adding replicas does
not spend the budget faster or skip the backoff. The native database adapters
supply savepoints. A custom transaction adapter without savepoints uses a
durable lease around its handler transaction, then records a known SQL failure
after rollback before releasing that lease. A plain database handle without
transactions also leases delivery, but its database effects remain
at-least-once. These leased low-level `drainOutbox` handlers default to a
ten-minute timeout; set `handlerTimeoutMs` explicitly for a different bound. An
expired lease after a crash can deliver again without inventing a failed
attempt, so external effects must still be idempotent.

The relay is not wired by default. Pass `relay: "in-process"` to `createApp` for
the single-process shape, or run a separate `hazelnut relay <app> --loop`
process for multi-replica deployments and acknowledge it with
`relay: "external"`. A bare serve-only boot with async work declared refuses
(`relay/decision-written`) rather than fill an undrained outbox. A poison
message lands in a dead-letter queue — observable, never silently dropped — and
`hazelnut redrive` prints a plan; `--execute` moves it back once you have fixed
the cause.

You can also hold the relay on a running deployment without a deploy. After
`hazelnut ops <app> pause-relay --execute`, every replica checks the hold before
its next poll. A poll already in progress can finish its batch. `resume-relay`
releases the hold. The companion lever caps a rate-limit budget key the same way
— `hazelnut ops <app> cap <key> <n> --execute`, which can only tighten what the
app declared. `hazelnut ops <app>` on its own prints what is set and writes
nothing; the section on operator levers in `DEPLOY.md` has the full shape.

### Async defaults are not interchangeable

<!-- async-defaults:begin -->

| Door                       | Default / boundary                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| In-process relay polling   | `relay: { mode: "in-process", intervalMs: 1000 }` is the boot object form; omitted `intervalMs` and the string `"in-process"` both poll every 1000 ms. Overlapping ticks are skipped. This is not OTLP's export interval.                                                                                                                                                                                                                                            |
| Task retries               | `defineTask` defaults `maxAttempts` to 1: the first failed attempt is terminal. Set the task's `maxAttempts` explicitly to opt into retry; the relay global does not silently turn this into ten attempts.                                                                                                                                                                                                                                                           |
| Task result URL            | A successful serialized result over `taskResults.storageThreshold` (default 256 KiB) offloads only with storage bound. Poll mints a `resultUrl` for 300 seconds instead of `result`; without storage the original result stays inline. The internal marker is `{ "$hzStorage": key }`; that reserved result key is refused in user results.                                                                                                                          |
| Workflow step claim        | `defineWorkflow({ leaseMs })` chooses a finite positive crash-reclaim lease. Omission covers the step deadline plus 60000 ms; the default deadline is 600000 ms, so that lease is 660000 ms. `stepTimeoutMs: false` keeps the 300000 ms floor. A concurrent database heartbeats a live step every third of its lease. An explicit `leaseMs` is kept even when shorter than the deadline; 0 is not opt-out.                                                           |
| Framework drain batch      | File GC, re-embed and read-model maintenance each select at most 200 ready rows per pass with `FOR UPDATE SKIP LOCKED`. This fixed bound is not the subscriber relay's `batch` setting.                                                                                                                                                                                                                                                                              |
| File GC / re-embed lease   | File GC and re-embed each claim for their effect deadline plus 60000 ms. The default deadline is 600000 ms, so the default claim is 660000 ms. Concurrent databases refresh every 10000 ms; non-concurrent databases do not heartbeat. A crash can wait out that claim before reclaim; external effects remain at least once.                                                                                                                                        |
| Missing re-embed provider  | The job throws, retries with backoff and dead-letters at 10 attempts; it never writes null or marks a missing-provider rebuild complete. Repair the provider before redrive.                                                                                                                                                                                                                                                                                         |
| Ordered-head stall breaker | `runLiveRelay` defaults `stallBudget` to `{ maxHeadAgeMs: 600000, maxCumulativeAttempts: 10 }`. Passing either bound force-dead-letters an ordered event head so later work can advance; the age counts from the head's first failure, not from when it was written. Queue rows are exempt. `stallBudget: {}` explicitly disables this breaker. A handler that already holds the claim finishes that delivery; the breaker writes no corpse until the claim is free. |

<!-- async-defaults:end -->

### Bind a subscriber's topic to the emitter {#subscriber-from}

A `topic` is a string. At runtime a string that matches nothing never fires —
there is no throw. Renaming an emitted topic, or mistyping one, is exactly that
unless you close it.

Close it at the type level: name the emitting module in `from:`, and `topic`
narrows to the union of what that module declares it `emits`.

<!-- @conformance:ts imports=defineModule,defineResource,defineSubscriber -->

```ts
import { defineModule, defineResource } from "hazelnut";
import { defineSubscriber } from "hazelnut/async";
import { z } from "zod";

const invoice = defineResource({
  name: "invoice",
  schema: z.object({ total: z.number() }),
  features: { versioning: false },
});

export const billing = defineModule({
  name: "billing",
  resources: [invoice],
  emits: { "invoice.paid": z.object({ id: z.string() }) },
});

export const onPaid = defineSubscriber({
  from: [billing], // required; binds `topic` to this producer's declared emits
  topic: "invoice.paid",
  name: "on-paid", // the durable cursor is keyed on this; two consumers of one topic must differ
  handler: (event, ctx) => Promise.resolve(void [event, ctx]),
});
```

Omit `from:` or pass a topic outside the producer's `emits` and `deno check`
refuses the file:
`Type '"invoice.payd"' is not assignable to type '"invoice.paid"'`. Write
`from:` on every subscriber you author — it costs one line and makes a topic
rename a compile error.

By default, a handler runs as the caller whose operation started the work. An
event emitted, a job enqueued or scheduled, a task submitted and a workflow
started inside an operation all carry that caller, so `ctx.actor` in the
subscriber, worker, task or workflow step is that caller and every `rowPolicy`
applies to it, on reads and writes alike. A chained emit carries it on. A cron
job, and work the framework runs for itself (read-model upkeep, re-embedding,
purges), runs as the system principal instead. So a background write needs the
starting caller to be able to see the row it touches: grant that caller the
visibility, or make the write inside the operation. An explicitly authored
consumer `runAs: "system"` is a separate maintenance authority; a payload flag
cannot grant it. A chained message preserves the original originator rather than
inheriting that temporary elevation.

The rest of the async vocabulary, one verb per concern:

- **`defineSubscriber`** — react to an emitted event (push); name the emitting
  module in `from:` so the topic is checked (above).
- **`defineWorker`** — consume a durable queue (pull).
- **`defineTask`** — long work a caller submits from an op
  (`ctx.tasks.<name>.submit`) and then polls. There is no `POST /tasks`. Poll
  `GET /tasks/:id` (a non-terminal answer may include `cancelRequested`). That
  poll answers `Cache-Control: private, no-store` and `Vary: Authorization`.
  Cooperative cancel is `DELETE /tasks/:id`. A cancellation recorded before the
  worker's first check skips the handler. When the worker has an independent
  database connection, the runner checks for cancellation about every 100 ms
  while the task runs and aborts the task's `ctx.signal` when requested; pass it
  to signal-aware external calls. Each running task adds these reads. If the
  handler returns after cancellation or throws its cancellation error, the
  worker records `cancelled` and commits the handler's earlier writes in the
  worker transaction. An unrelated failure still rolls that transaction back. A
  provider that ignores the signal can still complete an effect.
  Single-connection workers use `ctx.cancelled()` explicitly.

  Both poll and cancel answer only the actor that submitted the task, in its
  scope; anyone else — a peer in the same scope, an anonymous caller — gets the
  same 404 as an unknown id, and `ctx.tasks.<name>.cancel` follows the same rule
  for the op's actor. The owner is the actor's **type and ID** in that scope.
  Changes to claims or `onBehalfOf` do not create a different owner: a shared
  agent identity can poll and cancel its tasks across delegations, and the same
  idempotency key replays the same task. Use distinct actor IDs or scopes if
  delegations need separate task ownership. The HTTP poll/cancel paths also
  return 404 for malformed task UUIDs; task ids use UUIDs even when your
  resources use a different id strategy. An anonymous caller cannot submit a
  task: `submit` answers `forbidden`, because every anonymous caller would own
  it. An agent's submit counts against its scheduling budget like
  `ctx.queue.enqueue`, and over budget answers `business`. Cancel answers
  `{ cancelling: true|false }` — `false` when the task is already terminal
  (`succeeded` / `cancelled` / `failed`). A succeeded poll answers `result`
  (inline) or `resultUrl` (offloaded past `taskResults.storageThreshold`,
  default 256 KiB), never both. An offloaded poll with no storage configured is
  HTTP 500 with `body.error.kind: "storageUnconfigured"`. If an offloaded result
  is written but the terminal task update fails, a pooled relay records durable
  file GC; a single-connection relay directly attempts that delivery's
  result-key delete because it cannot safely issue a second DB write while its
  worker transaction is open. Retries reuse one key per outbox delivery; a
  redrive gets a fresh key, so delayed cleanup from the failed delivery cannot
  erase the later result. Storage deletes are at-least-once and bounded by the
  10-minute framework deadline.
- **`defineJob`** — a cron job. The native scheduler commits one claim and its
  database work per observed tick across replicas. Use an idempotency key for
  external effects because a rolled-back claim can be taken again.
- **`defineWorkflow`** — a journaled multi-step process that survives a crash.
  Start with `runWorkflow`, `ctx.workflows.<name>.start`, or the CLI; there is
  no automatic HTTP start route. Scoped owner inspection/cancellation use
  `GET`/`DELETE /workflows/{name}/{id}`, the corresponding typed client, and
  explicitly curated MCP `inspect`/`cancel` methods. See the
  [workflow boundaries](./door-map.md#workflows-tasks-and-deadlines).
- **`defineWebhook`** — an outbound HTTP sink, HMAC-signed and behind the SSRF
  floor, with the same retry and dead-letter path. Optional `maxAttempts`
  overrides the relay global for that webhook consumer (same as
  `defineSubscriber` / `defineWorker`). Delivery is **at-least-once**: treat the
  envelope `id` as an idempotency key on the receiver, and keep the handler safe
  to retry. Each POST is bounded by a **30-second** delivery timeout
  (`AbortSignal`); that is independent of the relay's `handlerTimeoutMs`
  (default 10 minutes) which bounds the whole consumer attempt. Timeouts,
  transient network failures, HTTP 408/429 and server failures retry within that
  budget. Other HTTP 4xx and SSRF floor refusals go directly to the dead-letter
  path; fix the receiver or destination before redriving them. What the SSRF
  floor is, and the one gap it does not close, is below. When signing is on (the
  default), every delivery carries `X-Hazelnut-Signature: t=<unix>, v1=<hex>`
  where `v1` is HMAC-SHA-256 of `t + "." + body` under the webhook's `secret`,
  and `body` is the JSON envelope `{ id, topic, payload }` (`id` is the delivery
  idempotency key). Use `verifyWebhook(secret, signature, rawBody)` before
  parsing an inbound body; its default skew window is five minutes and
  `maxSkewSec` can narrow it. A valid signature does not deduplicate the event;
  persist its envelope ID at the receiver. Set `sign: false` to opt out (boot
  still requires a secret unless you do).
- **`defineUpcaster`** — read an older stored event forward. Events outlive the
  code that wrote them, so when a topic's payload shape changes you declare
  `defineUpcaster({ from, upcast })` — one total vN→vN+1 transform — and
  register the links per topic under
  `upcasters: { <topic>: { links, currentVersion } }` on your config. App-bound
  `ctx.emit` and transition events stamp that current revision by default; when
  omitted, `currentVersion` is derived from the last link's next revision. A
  topic without a configured chain defaults to revision 1. An explicit
  `schemaVersion` overrides the default: the caller must ensure it describes the
  actual payload. The low-level `emit` helper has no app registry and retains
  its explicit-version-or-1 default. Historical events keep their stored
  version. The relay walks the chain up to the revision the handler expects
  before parsing. A chain with a missing link throws **at boot**, not at
  consume, because the alternative is a stored payload reaching a handler
  un-upgraded and dead-lettering in production.

The framework's own feature sweeps ride the same tick, wired by the sibling
`scheduler: "in-process" | "external"` boot choice. Use the **Background
retention** table in [`hazelnut launch`](./cli/launch.md) to check each
framework store's eligibility and age before relying on its history: processed
outbox/fences, password refresh and tasks have distinct seven-day rules;
windowed counters wait for their own window to close.

Choose **`defineJob`** for recurring declared cron work: put the declaration in
`config.jobs`, give its handler an idempotent single-tx body, and the scheduler
claims one inferred UTC-minute bucket across replicas before it runs. Deno does
not provide an intended-slot timestamp, so the adapter floors observed callback
time to its UTC minute. Callbacks observed in the same minute share a bucket,
including delays of 30–59 seconds. A delay into a later minute uses that later
observed minute; missed minutes skip to latest. Clock skew across a minute
boundary can split observations. The adapter cannot reconstruct an unobserved
scheduled slot. With `resources: [...]`, its handler receives the same
transaction-bound system `ctx.data` face as a consumer; a throw rolls both its
writes and its tick claim back, so the bucket can run again. A committed bucket
runs once, but the delivery ceiling is still at-least-once: make the body safe
to retry, and make it safe if a later bucket overlaps a slow earlier one.
`scheduler: "in-process"` needs `--unstable-cron` and otherwise refuses at boot;
`"external"` means your separate scheduler process calls
`startFeatureScheduler(app, db)`. Both default Deno scheduler doors require a
transaction-capable `Db &
Transactor`; a bare `Db` refuses before registration
so a crash cannot leave a permanently claimed cron bucket. A custom injected
`Scheduler` owns its own delivery guarantees.

Choose **`ctx.schedule(at, name, payload)`** (or the lower-level `scheduleOnce`)
for one durable future queue row, not recurring cron. It becomes eligible at the
exact requested instant and a matching relay worker consumes it on a later poll;
a past time runs on the next poll rather than disappearing. The same
`(name, instant, payload, scope)` is a no-op on retry after passing the
ready-backlog watermark, while a different payload or scope gets a separate row
and different instants in the same minute remain distinct — so two tenant
partitions never collapse into one another. Cron uses its separate null-scope
index. Use `defineWorkflow` instead when a multi-step flow needs durable
in-place resume or per-step completion.

### Born-on queue and emit budgets

`createApp` installs two per-source budgets even when you omit `schedulingCap`.
They limit committed effects, not inbound HTTP requests:

| Effect door                            | Default budget    | Counter                         |
| -------------------------------------- | ----------------- | ------------------------------- |
| `ctx.queue.enqueue(name, payload)`     | 120 / 60 seconds  | Scheduling                      |
| `ctx.queue.schedule(at, job, payload)` | 120 / 60 seconds  | Scheduling                      |
| `ctx.schedule(at, job, payload)`       | 120 / 60 seconds  | Scheduling (the same alias)     |
| `ctx.emit(message)`                    | 3000 / 60 seconds | Emit (separate from scheduling) |

The default store uses a fixed window starting with the first admission,
resetting on an admission attempt after that window expires; it is not a sliding
window or a UTC-minute scheduling bucket. The source identity is:

| Actor                                                    | Budget key            |
| -------------------------------------------------------- | --------------------- |
| Agent                                                    | `agent:<id>`          |
| System with `onBehalfOf`                                 | `origin:<onBehalfOf>` |
| User, anonymous, null, or plain system without an origin | Exempt                |

`agent:same` and `origin:same` are different buckets, not one shared initiating
agent counter. Emit uses `emit:`-prefixed keys, so an emit never spends the
scheduling budget. A one-shot duplicate that reaches scheduling dedup returns
`false` without spending quota; only a newly won slot counts. A successful
enqueue/emit returns its row id; a newly won schedule returns `true`.

A schedule attempt checks the global ready-backlog watermark before dedup, then
charges the per-source quota only to a newly won slot. Even an identical retry
can therefore fail with `timeout` at the watermark instead of returning `false`.
In a write operation that failure rolls back earlier writes; the already
scheduled row stays intact. Drain ready work and retry, or explicitly disable
the separate watermark with `outbox: { maxReadyBacklog: false }`. Turning off
`schedulingCap` does not bypass that wall. Recurring cron ticks use a separate
exempt producer; this is the one-shot schedule contract.

Going over either budget throws a kinded `business` failure before its effect
can commit. In a `tx: "write"` operation this rolls back the operation's earlier
writes, outbox effects and quota increment. HTTP returns 422; MCP returns a
business tool error under HTTP 200, preserving the JSON-RPC request id. This is
not the inbound rate limiter's 429.

Tune the family with `schedulingCap: { cap: { max, windowSec }, emitCap? }` on
your app config. Omitting `store` keeps the built-in atomic store bound to the
current transaction's database; tuning a budget does not require writing a
store. An empty card keeps both born-on defaults, and an omitted `cap` keeps 120
/ 60 seconds, so an emit-only card is valid too. An optional custom `store` is a
factory `(db) => SchedulingCapStore`; a supplied non-function, including `null`
or a store object instead of a factory, refuses at boot. The factory is called
with the current database when a context is built, never during boot. A custom
store must make check-and-admit atomic. A supplied budget card still needs both
`max` and `windowSec`; null or array config/budget cards refuse at boot.
Omitting `emitCap` still uses 3000 / 60 seconds, even with a custom scheduling
cap. `emitCap: false` disables only emit's per-source budget;
`schedulingCap: false` disables both. Neither disables the separate whole-app
`outbox.maxReadyBacklog` watermark, whose default is 50000 ready rows and whose
failure is kinded `timeout`. The per-source card covers the explicit context
verbs above, not every framework-generated transition/task/cron outbox row. A
lower-level raw `scheduleOnce` is not the born-on app-bound context surface.

`ctx.queue.enqueue(name, payload)` and `ctx.schedule(at, job, payload)` — and
`ctx.emit({ kind: "queue" })` — may name only a topic some `defineWorker` in
your app drains — a cron `defineJob` does not drain a one-shot. Any other name
is refused with `queue/topic-declared` before a row is written, so a typo fails
at the call instead of waiting in `_outbox` until it dead-letters. When a
separate process drains the topic, list it in
`createApp({ externalWorkers: ["..."] })`. `deno check` still accepts any
spelling — the refusal happens when the call runs, and the structural check in
your CI run warns on a literal ahead of time. `_task:<name>` is reserved for
framework task drains: writing an ad-hoc queue row to that topic cannot run a
sibling task, because its worker also requires the stored task row's declared
name to match. `ctx.tasks.<name>.submit(input)` and
`ctx.workflows.<name>.start(input)` are different: `hazelnut verify` cross-
checks the literal name you write against your declared `defineTask` /
`defineWorkflow` set and refuses the build on a typo, the same way it refuses a
dangling `can()` permission key — but only when the name is a literal in your
source, never one built from a variable. Operation-nested workflow start
requires a concurrent pool (`Db.concurrent`): the journal keeps the caller's
transaction, while identity and failure progress use an independent recording
connection. Single-connection PGlite refuses this nested start with `validation`
before the body runs; its failure record could otherwise disappear with the
operation's rollback. Choose standalone `runWorkflow` when completed steps must
commit independently of the surrounding operation, or use
`hazelnut run-workflow`; see
[workflow boundaries](./door-map.md#workflows-tasks-and-deadlines).

### The outbound SSRF floor, and the gap it does not close

Every outbound call the framework makes for you — `defineWebhook` delivery, and
`safeFetch(url, init?, opts?)` when you call an external URL by hand from boot
or a seam — goes through one guard:

- **HTTP(S) only.** `https:` is the default; `allowInsecureHttp: true` permits
  `http:` for a dev receiver you own. It never enables other schemes such as
  `gopher:`, `dict:` or `file:`.
- **A DNS pre-flight** validates both address families. Only `NotFound`/no-data
  counts as an absent family; permission, timeout and resolver failures refuse
  before transport even if the other family is public. It refuses private,
  loopback, link-local, ULA, CGNAT, cloud-metadata, multicast and deprecated
  IPv6 site-local (`fec0::/10`) addresses. It reads the resolved BYTES, so the
  v4-mapped, v4-compatible and NAT64 spellings of a private address are refused
  too; it also checks the embedded endpoints of 6to4, ISATAP and Teredo and
  blocks the local-use NAT64 prefix. `allowPrivateNetwork: true` is the explicit
  opt-in for a receiver you know is internal.
- **`redirect: "error"`.** A redirect is the classic pivot around the check
  above, so a redirected outbound call fails instead of following. That failure
  is not retried.

By default the transport connects only to an address from the validated DNS
answer; HTTPS still authenticates the original hostname. It never retries an
unpinned connection after a failure. `timeoutMs` and caller cancellation bound
waiting for DNS; a late lookup cannot start transport after that refusal.
`hazelnut launch` derives resolver grants alongside named destinations; see
[Launch](./cli/launch.md). A caller-supplied `fetchFn` is trusted to enforce its
own connection policy. `allowPrivateNetwork: true` uses native fetch because it
explicitly authorizes private destinations.

The pinned transport supports streamed bodies and gzip, deflate and Brotli
responses. It does not use ambient HTTP proxy settings and refuses request
`integrity`, custom native HTTP clients, URL credentials, and a `Host` header
different from the URL authority; if a proxy is required, supply a trusted
`fetchFn` that enforces the destination policy. The pinned transport also
refuses explicit `content-length` and hop-by-hop headers such as `connection`,
`transfer-encoding` and `upgrade`; it manages those headers. An uncapped pinned
response is reconstructed: its `url` is the requested URL, its `type` is
`default`, and its headers are mutable. When `maxResponseBytes` is set, the body
errors during reading if it exceeds the cap; a wrapped response with a body has
an empty `url`. The capped stream also stops reading on the caller's request
signal. Status and header values are copied. An uncapped response from native
fetch or a supplied transport is returned unchanged. Use a separate network
boundary where an injected transport or a deliberate private-network opt-in can
reach internal services.

### Driving the relay yourself

`relay: "in-process"` and `hazelnut relay <app> --loop` both run application
delivery and framework maintenance, including read-model refresh, file
collection and vector rebuild. Use these deployment modes when an app relies on
that maintenance.

`runLiveRelay` delivers the subscribers and workers in the supplied registry.
Use it when a test needs to wait for one of those consumers, or when you own the
application delivery process. You can import it from `hazelnut/async`.

<!-- @conformance:ts imports=drainOutbox,runLiveRelay,startFeatureScheduler -->

```ts
import {
  drainOutbox,
  runLiveRelay,
  startFeatureScheduler,
} from "hazelnut/async";
```

<!-- @conformance:ts imports=App,Db,Transactor,drainOutbox,runLiveRelay,startFeatureScheduler -->

```ts
declare const app: App; // the model from createApp(config)
declare const db: Db & Transactor;

// One live pass: poll repeatedly and return cumulative delivery totals.
// Each consumer has its own claim and retry state.
const totals = await runLiveRelay(
  db,
  app.relay!,
  { batch: 50, maxAttempts: 10 },
  app,
);
console.log(totals.processed, totals.failed, totals.dead);

// the framework's own cron work — feature TTL sweeps and the `expiry` purge. Needs `--unstable-cron`;
// without the flag registration refuses (`scheduler/unstable-cron`). `scheduler: "in-process"` calls exactly this for you.
startFeatureScheduler(app, db);

// The primitive underneath runs one poll with one handler for its selected
// messages. Leases fence concurrent drains. The handler's external effects are
// at-least-once. Use this for a drain outside your declared consumers.
await drainOutbox(db, {
  handler: async (m) => {
    console.log(m.topic, m.payload);
  },
});
```

One `runLiveRelay` call runs polls without sleeping until a poll makes no
progress or `maxCycles` is reached (default 1000). Each poll can advance one due
ordered event per aggregate, so one pass can deliver several events for the same
row in order. Future and backed-off messages can remain queued. Pass
`{ maxCycles: 1 }` to step one poll.

When you pass an `app` and declare subscribers or workers, supply a
transactional `db` or `opts.transactor` so each claim and database-writing
delivery run in one transaction. Setup and boot-guard failures also reject the
returned `Promise`. Handle them with the same `await` / `catch` path as drain
failures.

### Notify a live screen when a topic changes

Declare the topics a screen may observe in `push.topics`. Each must also appear
in your app or module's `emits`. Write an `observe(ctx, db)` policy for each
one; it must return `true` to allow observation. Grant this only to callers who
may know that **any event on that topic in their scope** happened. A permission
to read one row is not enough to observe all rows' activity.

For example, put
`push: { topics: { "ticket.resolved": { scope: "required", observe } } }` in
your config. Have `observe` check the current staff grant using the supplied
database and resolved actor. For immediate role revocation, read current grants
rather than trusting roles cached in a token. An initial observation denial is
`403 forbidden`; a throwing resolver/policy is `503 auth_unavailable`.
Mid-stream resolver and policy failures close the stream without a diagnostic
frame. Ordinary read permissions and row filters still apply when you refetch.

Choose `scope: "required"` for an invalidation-only topic carrying tenant or
other scoped changes. A topic with `rows` defaults to required when its resource
is scoped; other topics default to `scope: "optional"`. Required topics reject
null/empty scope before event publication and refuse an empty-scope observer.
The relay also refuses older/external unscoped messages into its durable failure
path. Optional global revisions use the empty-scope namespace; they never fan
out into another scope's observers. Queue workers of the same topic name remain
a separate delivery kind and do not publish an invalidation.

Connect to `GET /events/ticket.resolved` with your usual credentials. The
response is `text/event-stream`. When the topic declares only `observe`, handle
`event: invalidate` with `data: {}` by refetching through your read API. When it
also declares `rows: { resource: "ticket" }`, handle `event: rows` with a JSON
array containing the full, unpaged live snapshot for you. That resource name
must identify one declaration; two schemas that reuse it are refused at boot. It
uses the same row policy and wire projection as GET list; GET find may declare
different columns. HTTP defaults to a 100-row page, while SSE does not apply
that page limit or promise the same row order; a longer SSE frame is not a leak.
For same-origin browser `EventSource`, an eligible cookie reaches your cookie
resolver automatically. For a cross-origin stream, use
`new EventSource(url, { withCredentials: true })` and set `http.cors` to
`{ origins: ["https://your-frontend.example"], credentials: true }` on the app.
Use the exact frontend origin. The cookie still has to be eligible for that
request under the browser's cookie rules. For bearer tokens, use a streaming
fetch client that supplies the Authorization header and parses SSE frames across
chunk boundaries. Reconnect after a closed stream with valid credentials;
refetch (or replace the rendered list) on every initial frame.

Run your migrations before serving the new declaration and keep the relay
running. The relay stores a change token per topic and scope in the database, so
separate relay and HTTP processes work together. These tokens remain until you
remove their rows; storage grows with distinct topic/scope pairs, not event
count. Nothing copies the event payload into a notification. Row frames re-read
the live table through the ordinary list door.

Allow for up to one polling interval after relay delivery. The server checks
once per second, coalesces changes, and closes connections after one minute;
clients reconnect. Each router admits up to 128 **admitted** streams. When full,
a capacity preflight returns 429 with `Retry-After: 1` before auth/observe work;
a second check after observation handles racing admissions. A connection counts
only after `observe` succeeds, so a slow IdP or pre-admission abort consumes no
slot. If you set `http.requestTimeoutMs`, keep it above 60 seconds for the full
one-minute streaming lifetime (or omit it): the deadline remains active until
the SSE body ends and closes an admitted stream when it expires. Slow clients
accumulate no event queue. Configure proxy timeouts for streaming and disable
response buffering. This costs fresh authorization and database reads per active
stream. Notifications have no replay or exactly-once guarantee; they tell the
screen to fetch current state, or they carry that state when `rows` is declared.

### Starting a workflow

`defineWorkflow` declares; **`runWorkflow`** starts or resumes one run with
explicit input and a stable workflow id. The operator
`hazelnut run-workflow <name> <app>` is plan-first: select a concrete run with
`--workflow-id`, supply JSON `--input`, and add `--execute` to run it. Use
`--scope` for its original scope. Input is not reconstructed from the journal.
The app can supply built KMS, storage and datasources through `workflowSeams()`
(or `relaySeams()`); see the [workflow command](./cli/run-workflow.md). Pass a
transaction-capable root adapter to standalone `runWorkflow`; a bare Db refuses
before the body starts. The operation-scoped `ctx.workflows.<name>.start()` path
requires a concurrent pool (`Db.concurrent`). Its journal and step database
writes keep the caller's transaction; identity and failure progress use an
independent recording connection so the failure record survives caller rollback.
On single-connection PGlite this nested start refuses with `validation` before
the body runs. Standalone `runWorkflow` on a transaction-capable root still
works there, with journal commits per step; the `hazelnut run-workflow` operator
command is the other entry. A pool does not make the nested journal commit
independently.

<!-- @conformance:ts imports=App,ConsumerCtx,Db,WorkflowConflictError,defineWorkflow,runWorkflow,z -->

```ts
import { z } from "zod";

declare const app: App;
declare const db: Db;
declare const base: ConsumerCtx; // the consumer surface a relay handler is given

const onboarding = defineWorkflow({
  name: "onboarding",
  run: async (input: { userId: string }, ctx) => {
    // every `step` is journaled by its id — on resume, a completed step short-circuits to its recorded result
    const account = z.object({ id: z.string() }).parse(
      await ctx.step("open-account", () => ({ id: input.userId })),
    );
    await ctx.step("send-welcome", async () => {
      console.log(account.id);
    });
  },
});

try {
  // the SAME workflowId is a RESUME, not a second run: execution picks up at the first unfinished step
  await runWorkflow(
    db,
    onboarding,
    { userId: "u-1" },
    base,
    "onboard:u-1",
    app,
  );
} catch (e) {
  if (!(e instanceof WorkflowConflictError)) throw e;
  // a concurrent runner holds this step's claim — back off and resume later; never re-run the body
}
```

The `workflowId` defaults to the workflow's name, which means **one logical run
per name**. Pass your own stable id (`onboard:u-1`) the moment two runs can be
in flight at once, or the second caller resumes the first one's journal. A
`WorkflowConflictError` is not a failure — it is the losing side of a race
telling you the peer is still alive.

The journal partition is also bound to the workflow declaration, scope and
submitter's actor type and id. A different submitter, declaration or scope
cannot reuse that `workflowId`; a CLI system actor cannot take over a user's
bound run merely by knowing its id. Legacy journal rows without a recorded
identity stop with `workflow/identity-unbound` after upgrade until an operator
verifies and binds their original owner. The
[legacy binding procedure](./cli/run-workflow.md) includes the exact `submitter`
text; leaving it `''` allows any submitter in the same declaration/scope to
resume but keeps app inspection and cancellation hidden. Do not guess the owner.
`ctx.step` ids may not contain `:` because that character separates the workflow
and step parts of `stepCtx.idempotencyKey`.

For a new run, `workflowId` can use up to 2,679 UTF-8 bytes. A new step key can
use up to 2,680 UTF-8 bytes across the run and step ids combined. The framework
checks the run id before binding it and each step key when the body reaches that
step. An oversized new step key returns `validation` before its callback runs.
The identity and any earlier standalone commits remain available for resume.
Existing journal and progress keys can still exceed the limit. A step without
either record must fit the new limit, including when it belongs to an older run.

The input is supplied by the caller again on each invocation; it is not stored
or compared as part of workflow identity. Keep it unchanged when resuming the
same `workflowId`: completed steps replay their old results while unfinished
steps receive the current input. Use a different `workflowId` for a different
logical run.

Resolved claims are supplied again on every invocation. An unfinished step runs
with that submitter's current resolved actor and claims; the journal does not
save or restore the original claims. Removing a claim can therefore make a
resumed step's policy refuse or hide a row that was visible before interruption.
Completed steps still replay their recorded results. Authenticate and resolve
the caller's current authority before resuming a run.

**A step is durable while its completed journal row is present.** `runWorkflow`
commits each step independently and replays results from that journal on resume.
A restored backup can predate a completed row. If the run resumes on that
database, the step can run again with the same idempotency key. Reconcile
external effects before resuming a restored run. See the
[workflow command](./cli/run-workflow.md).

`ctx.workflows.<name>.start()` called from inside an op keeps every journal row
in the operation's transaction. A `tx: "read"` operation cannot start one; that
start writes. If anything throws later in that same op — a later step, or your
own code after the workflow call returns — the rollback erases every step's
`done` mark from that run, not only the part that threw. A resume then finds no
row for the earlier steps either, and re-runs them, re-firing any external
effect (a charge, an email) they already committed. Guard a non-idempotent
effect with `stepCtx.idempotencyKey` if you start workflows this way, or start
from `runWorkflow` / `hazelnut run-workflow` when a step's durability must not
depend on the rest of the op.

Workflow journals, idempotency results, and task values preserve their JSON
types across database adapters. A string such as `"42"` remains a string when
replayed; it is not reinterpreted as the number `42`.

## 10. Seams you wire

The framework owns the **contract**; you wire the substrate once at boot. The
Default column is the door: `embed` and `storage` have none.

| Seam                   | What it is                          | Default                     |
| ---------------------- | ----------------------------------- | --------------------------- |
| `db`                   | the Postgres connection             | none — obligatory           |
| `datasources`          | additional SQL databases            | none                        |
| `kms`                  | key custody for `encrypted`         | local app key               |
| `embed`                | the embedding provider for vectors  | none — required if declared |
| `storage`              | the driver for `file()` fields      | none — required if declared |
| `logSink`              | the provenance record stream        | stderr JSON                 |
| `tracer` / `alarmSink` | OpenTelemetry spans, alarm delivery | no-op                       |

`logSink`, `tracer` and `alarmSink` are process-wide, not `createApp` arguments:
install each once at boot with `setLogSink`, `setTracer` and `setAlarmSink` from
`hazelnut/faces`, which also exports the `LogSink`, `ProvenanceRecord`,
`Tracer`, `AlarmSink` and `Alarm` types you implement. `installOtlp` installs
the tracer and a metrics log sink for you.

Reach a second SQL database with `ctx.datasource(name)`. Its statements obey the
same rule as `ctx.query`'s: the SQL text lives in a `queries/` file (§4). This
door is a second connection, never a second seam.

Declare `datasources: { analytics: { access: "read" } }` on the app and supply
the live connection as `boot.datasources.analytics`. A declaration's `url` is
documentary, not an automatic connection. `access` is required: `"read"` rejects
statements whose leading keyword is not in the read allowlist; `"readwrite"`
permits best-effort writes on that separate connection, outside the owned
operation transaction. This lexical guard does not guarantee read-only effects:
`WITH` can hide writes, `EXPLAIN ANALYZE DELETE ...` executes the deletion, and
`SELECT` can call functions with data or session effects, such as
`set_config(..., false)`. Enforce data permissions with a read-only database
credential and restrict callable functions where necessary; a read-only role
alone does not prohibit every session setting. Neither mode applies the owned
resource WHERE-stack, scope or rowPolicy; use the transactional outbox for
reliable cross-database writes.

The framework uses `storage.delete` for durable file GC and `embed` for durable
vector rebuilds. Each external wait has the relay's 10-minute deadline. The
current Ports cannot accept cancellation, so a late provider call can still
finish; the drain stops waiting, releases its lease, and records retry or DLQ.
Make both effects idempotent, just as you would any other at-least-once worker.

An embedding provider must return exactly one `Float32Array` for each input
text; every vector must have the declared `dims` and contain only finite
components. Hazelnut copies and checks the result before writing it. A malformed
result leaves the source write committed and the re-embed job retryable (or
dead-lettered after the retry limit); it does not turn a committed create into a
failed HTTP response.

### Embedding geometry and index width

Declare `vector: { field, source, dims, model? }` on the resource and wire an
embedding provider with the same width. `dims` has no framework default: choose
a positive integer that your provider actually returns. An explicit `model` must
match the provider id; omitting it uses that provider id.

`semanticSearch` is a repo helper, not HTTP QUERY or `ctx.data`. Like repo
`list` it applies the resource's declared `rowPolicy` when you pass none,
decrypts encrypted fields with the KMS you pass last, and returns each row with
`_distance` and `_stale`. The latter is true when a retained vector predates its
current source text; null vectors or null sources are excluded. Its query uses
cosine distance (`<=>`), not Euclidean distance or raw inner product. The HNSW
index uses the matching cosine operator class. For example, a query `[1, 0]`
ranks `[10, 0]` ahead of `[1, 1]`: direction, not vector magnitude, defines this
geometry. HNSW is approximate nearest-neighbour search, not a guarantee of exact
recall. The helper uses `hnsw.iterative_scan = 'relaxed_order'`, so index
results can also be slightly out of distance order.

| Declared `dims` | Column       | HNSW operator class  | Schema application                                   |
| --------------- | ------------ | -------------------- | ---------------------------------------------------- |
| 1–2000          | `vector(N)`  | `vector_cosine_ops`  | within the pgvector index width limit                |
| 2001–4000       | `halfvec(N)` | `halfvec_cosine_ops` | within the pgvector half-precision index width limit |
| above 4000      | refused      | none                 | composition refuses before schema application        |

Above 2000 dimensions, storage is half precision; this is not a provider model
change or an automatic reduction in dimensions. Composition rejects zero,
negative and fractional widths and widths above the derived index's 4000 ceiling
before schema application. Widths 2001–4000 use `halfvec`. Apply the schema on
your actual pgvector deployment before serving. Use pgvector ≥ 0.8.0 for the
filtered iterative scan. Do not confuse dimension width with `semanticSearch`'s
`maxScanTuples` bound: that controls search work, not the embedding shape.
Omitted `maxScanTuples` is 20000 and sets `hnsw.max_scan_tuples` for that
search; approximate retrieval can still return fewer than `k`. Model or width
changes need an expand-contract migration; see [Migrate](./cli/migrate.md),
**Data migrations**.

### The shipped constructors

Four of those seams ship a ready driver, so wiring one is an argument rather
than an implementation.

<!-- @conformance:ts imports=Db,appKeyKms,awsKms,createApp,decodeMasterKey,defineConfig,defineResource,localDriver,openaiEmbed -->

```ts
declare const db: Db; // the connection main.ts built (§3)
const doc = defineResource({
  features: { versioning: false },
  name: "doc",
  schema: z.object({ body: z.string() }),
});
const config = defineConfig({ resources: [doc], modules: [] });

export const app = createApp(config, {
  db,
  // Key custody for `encrypted` fields. `appKeyKms(decodeMasterKey(<base64>))` is the local app-key adapter;
  // `decodeMasterKey` refuses a secret that is not 32 bytes of generated material — truncated, printable
  // (`changeme…`), or low-entropy (fewer than 20 distinct byte values) — so a placeholder cannot become
  // the wrapping key. `awsKms` moves custody
  // out: it wraps and unwraps through AWS KMS and never sees the value plaintext, so a stolen database dump
  // is not a stolen key. Each KMS HTTP call aborts after 30 seconds by default; set timeoutMs when the
  // deployment needs a different bound.
  kms: Deno.env.get("AWS_KMS_KEY_ID")
    ? awsKms({
      region: "eu-west-1",
      keyId: Deno.env.get("AWS_KMS_KEY_ID")!,
      accessKeyId: Deno.env.get("AWS_ACCESS_KEY_ID")!,
      secretAccessKey: Deno.env.get("AWS_SECRET_ACCESS_KEY")!,
    })
    : appKeyKms(decodeMasterKey(Deno.env.get("ENCRYPTION_KEY")!)),
  embed: openaiEmbed({
    model: "text-embedding-3-small",
    dims: 1536, // must equal the `vector` field's declared width
    apiKey: Deno.env.get("OPENAI_API_KEY")!,
  }),
  storage: localDriver({
    dir: "./files",
    // The route this process serves these bytes on. There is no default: naming
    // the base is choosing the path. `createRouter` answers GET `<serveBase>/*`
    // with `Content-Disposition: attachment`, the same read gate as `find`, and
    // a signed `exp=` so a leaked URL dies when the clamped TTL elapses. Off-box
    // drivers mint the store's origin instead.
    serveBase: "/files",
  }), // opt-in self-host driver; `file()` has no default
  relay: "in-process",
  scheduler: "in-process",
});
```

There is no `rateLimitStore` line, and that is the point: leave the key out and
a `Db` that can open transactions gets `pgRateLimitStore`, the shared Postgres
store, which is multi-replica-correct. You never write the safe wiring down.
Leave it out when `db` is **not** a Transactor and `createApp` refuses
(`throttle/store-coordinated`) — pass `defaultMemoryRateLimitStore()` to opt
down out loud.

`relay` and `scheduler` are the two keys that do **not** work that way, which is
why they are written out above even though this section is about the four
drivers. Leave either out and nothing takes over: the outbox fills and no
subscriber, worker or read-model ever fires, and the TTL sweeps over
`_idempotency`, `_outbox`, `_processed` and `_rate_limit` never run, so those
tables grow for as long as the app serves. Both keys take `"in-process"` (this
process does it) or `"external"` (a separate process does — a
`hazelnut relay <app> --loop` for the drain, your own `startFeatureScheduler`
for the sweeps). Leave `scheduler` out of a boot that has a database and
`createApp` refuses to compose the served app (same floor as `hazelnut launch`).
Leave `relay` out when the app has async work and `createApp` refuses until you
name `"in-process"` or `"external"`.

- **`localDriver`** puts `file()` bytes on the local disk. That is one replica's
  disk — a second replica cannot read them, so name a shared driver before you
  run more than one. Mint with `GET /<plural>/:id/:field/url`; the bytes door is
  `GET <serveBase>/*`.
- **`memoryRateLimitStore`** is the opt-DOWN. It counts in one process, so N
  replicas admit N times the limit. Pass it
  (`rateLimitStore:
  memoryRateLimitStore({ limit: 100, windowSec: 60 })`) only
  when you mean single instance, or when a test needs a deterministic window.
- **`defaultMemoryRateLimitStore`** is that same store with the framework's own
  floor already applied — 120 requests per 60-second window for an agent, 600
  for a human or anonymous caller. An agent caller gets a stricter per-minute
  budget than a human one, and you pass no numbers. It is what to reach for when
  your `db` is not a Transactor and you do mean single instance; the same
  N-replica caveat applies.

`awsKms` covers wrap and unwrap. An `encrypted: { equality: [...] }` field needs
an adapter that can also compute a blind index, which `awsKms` does not. The
same capability is required by `tamperEvident`; a served app refuses at boot
instead of accepting deployment and failing its first write. Use `appKeyKms` for
the chain, or an adapter that implements `equalityMacs`.

Swapping `appKeyKms` for `awsKms` on an app that already holds encrypted rows
strands them: every envelope names the key that sealed it. Serve with
`keyIdRoutingKms` while `hazelnut rotate-key` moves the rows, as the
[`rotate-key`](./cli/rotate-key.md) page shows.

Without `boot.clientIp`, anonymous callers share one rate-limit bucket. Supply
`clientIp: (request) => trustedAddressOrNull` only after your deployment has
validated its proxy boundary; a returned address uses `anon:<ip>`. Hazelnut does
not read `X-Forwarded-For` or any other IP header for you. Supplying your own
`rateLimitStore` replaces the born-on 120/600 floor, not just its persistence.

## 11. Testing

One caveat rides the whole harness and is easy to miss until production finds
it: a `tx: "read"` op is only held to read-only on a POOLED connection, so the
in-memory database below cannot show you a read op that writes. The section on
testing against real Postgres, further down, says what to do about it.

**`testCtx`** (from `hazelnut/test.ts`) gives you an in-memory-real context for
unit-testing handler logic over the real repository and feature hooks, with no
infrastructure. `testCtx({ app, scope })` returns `t.ctx` — the handler's world
— and `t.build.<r>(...)`, a fixture builder.

<!-- @conformance:ts imports=assert,createApp,defineResource,testCtx,z execute=true -->

```ts
import { assert } from "@std/assert";
import { createApp, defineResource } from "hazelnut";
import { testCtx } from "hazelnut/test.ts";
import { z } from "zod";

const product = defineResource({
  name: "product",
  schema: z.object({ name: z.string(), seats: z.number() }),
  features: { timestamps: true, scope: true, versioning: false },
});

Deno.test("testCtx runs the real repository write path", async () => {
  const t = await testCtx({
    app: createApp({ resources: [product] }),
    scope: "s1",
  });
  try {
    // `data` and `build` are keyed by resource name, so each face is optional until you narrow it — and a
    // literal `resources` array is what lets the types name them at all.
    const products = t.ctx.data.product;
    const build = t.build.product;
    assert(products && build);
    const created = await products.create(build({ name: "Widget", seats: 5 }));
    assert(created.ok); // the real write path stamped timestamps and scope; feature hooks ran too
  } finally {
    await t.dispose();
  }
});
```

A handler takes `ctx` — pass `t.ctx`. The shallow mode `testCtx({ data })` stubs
the surface when you do not want the real repository, and `moduleSlice` boots
one module in isolation when you want its boundary honoured.

Raw SQL from a `queries/` file runs here too. `t.ctx.query(sql, params)` — and
the `ctx.query` an operation calls under `t.runOp` — runs against the same
in-memory database the repository writes to, so your test sees the rows its
fixtures created and checks the query's joins, filters and result shape. What
the in-memory database cannot show is how a query behaves under concurrency,
isolation or a `unique` constraint; for those, inject a real connection as shown
under `t.runOp` below. In the shallow mode, pass a `query` stub — without one,
`t.ctx.query` throws instead of returning an empty result.

**`userActor(id, claims)`** builds the actor a resolver would have produced —
`userActor("u-1", ["license:issue"])` is the caller a policy-gated test needs,
and `userActor("u-2")` the one that must be refused. Reach for it rather than
hand-writing an `Actor` literal: it is the shape the authn seam produces, scope
and all. A handler still cannot fabricate one.

**`t.runOp(op, input, { actor, scope, idempotencyKey, now })`** drives a custom
operation through the **full** pipeline with the composed `ctx.data`,
`ctx.emit`, `ctx.tasks` and `ctx.readModels` surface wired for you. To test when
`op` is registered on the app, the harness dispatches its composed snapshot by
resource and operation name, preserving the production span, provenance, and
idempotency namespace. An unattached `defineOp` has no registered name and uses
the direct pipeline path. To test against real Postgres — the concurrency,
uniqueness and NULL semantics in-memory PGlite cannot show — import `withTestDb`
from `hazelnut/test.ts` and wrap the test in
`withTestDb({ backend: "postgres", url: TEST_URL }, async (db) => { ... })`.
Inject that callback's `db` into `testCtx({ app, module, db })` and dispose each
harness in `finally`. The helper needs a CREATEDB role on a dedicated test
cluster. It creates a fresh physical database, closes its pool and drops that
database after the callback, including when an assertion throws. It never resets
the database named by `TEST_URL`. Choose `{ backend: "pglite" }` for the same
callback on an embedded store; the API never reads database environment
variables or infers your chosen backend. Cleanup failure fails the test even
after a passing callback. Cleanup runs in pool-close, database-drop,
administrator-close order and attempts every step; if cleanup and the callback
both throw, normal `finally` precedence reports the last cleanup error. External
failure or interruption can leave a temporary database requiring operator
cleanup. For an older saved scaffold, add `-- --real-pg` after its `test:pg`
runner flags and set dedicated `TEST_DATABASE_URL`; upgrading the package does
not rewrite saved tasks or the backend choices in your own tests.

You can also open an isolated connection yourself: bind
`const sql = postgres(PG_URL!)` and pass
`testCtx({ app, module, db: postgresDb(sql) })`, which runs the same schema,
context and pipeline over the live connection. You own that connection: drop
only your own disposable test objects when preparing it, dispose the harness in
`finally`, and call `sql.end()` in an outer `finally`, because `t.dispose()`
never closes one you injected.

Two database floors need live-Postgres assertions. A pooled `tx: "read"`
operation runs inside a substrate `READ ONLY` transaction. That handle has no
autocommit or independent-transaction port, including inside a savepoint.
PGlite's default read path uses a framework SQL-write guard on its single
session instead; passing there does not prove Postgres's transaction boundary.
Exercise read-only enforcement through the injected `postgresDb` connection
above.

`deadlineMs` / `statement_timeout` is the second fidelity boundary. PGlite can
report the configured `SET LOCAL statement_timeout` while a blocking WASM query
runs to completion: it may occupy the JavaScript event loop, delay timer/abort
callbacks, and let a write commit after its requested deadline. A green PGlite
test, or reading the setting back, is not evidence of deadline enforcement, HTTP
504 or rollback. Run those assertions with
`testCtx({ app, module, db: postgresDb(sql) })` against live Postgres and check
both the timeout result and stored effects. SQL statement timeouts do not
preempt app-authored CPU loops or bound external I/O; keep CPU work bounded and
make external calls signal-aware.

### Freeze the clock

Time is the usual reason a passing test starts failing on a slow machine, and
the usual repairs — a `sleep`, a widened tolerance — make the test weaker rather
than the code better. Hand the harness a clock instead. `ctx.now()` then answers
whatever you say, both in `t.ctx` and inside every operation `t.runOp` drives:

<!-- @conformance:skip reason=fragment form=local-context context=issue modules=../hazelnut.config.ts -->

```ts
import { testCtx } from "hazelnut/test.ts";
import { config } from "../hazelnut.config.ts";

const t = await testCtx({
  app: createApp(config),
  scope: "s1",
  now: () => new Date("2026-01-01T00:00:00Z"), // every ctx.now() in this harness
});

const first = await t.runOp(issue, { plan: "pro" });
const second = await t.runOp(issue, { plan: "pro" });
// every ctx.now() in both reads 2026-01-01, so anything DERIVED FROM THE CLOCK
// matches across the two runs. Two things still differ: the row `id` (minted
// per row — `idSeed` below is the door for that one) and the
// `created_at`/`updated_at` stamps (written by Postgres, not by ctx.now()).
```

Pass `now` per call to move time between two otherwise identical runs —
`t.runOp(renew, { id }, { now: () => new Date("2026-06-01T00:00:00Z") })` is
five months later without waiting five months, so "does this expire?" is one
assertion instead of a mocked module.

**The `lint/no-nondeterminism` rule in the lint plugin is what keeps the harness
honest.** It refuses direct clock or randomness reads in the app source corpus;
examples include `new Date()`, `Date()`, `Date.now()`, `Date["now"]()`,
`crypto.randomUUID()`, `performance.now()`, `Temporal.Now`,
`globalThis.crypto.randomUUID()`, `const { random } = Math`,
`import { randomUUID } from "node:crypto"`, `import { v4 } from "uuid"` and
`import { ulid } from "@std/ulid"`. Take the clock from `ctx.now()` and let the
framework mint row ids, and the two knobs above then govern every value your
test can predict. It reads the BINDING and not the name you gave it, so a
namespace import under any local name
(`import * as anything from "node:crypto"`, then `anything.randomUUID()`), a
dynamic `await import("node:crypto")` (bound, destructured, or handed to
`.then`), a local alias of the object — or of `globalThis` — and a
version-pinned or registry-prefixed specifier are all the same read. What it
does not follow is a value handed to it from another file — assigning `Date` to
a variable there and exporting it, say. That it cannot see, so it does not claim
to. If one site genuinely needs the real clock or random source outside the
handler context, write `// hazelnut-escape: <why>` on it and the waiver is
visible in the diff instead of being a rule you quietly turned off.

**Two clocks exist and only one is yours.** `created_at` and `updated_at` are
stamped by PostgreSQL, not by `ctx.now()`, so the injected clock does not move
them. Assert on a column your handler writes from `ctx.now()`; treat the
`timestamps` columns as ordering, never as values you can predict.

### Freeze the ids

The other value you cannot predict is the row `id`. Add `idSeed` and you can:
the framework replays its whole minting stream — row ids, audit rows, outbox
messages — from that seed, so an operation that creates a row returns the same
id every run.

<!-- @conformance:skip reason=fragment form=local-context context=issue modules=../hazelnut.config.ts -->

```ts
import { testCtx } from "hazelnut/test.ts";
import { config } from "../hazelnut.config.ts";

const t = await testCtx({
  app: createApp(config),
  scope: "s1",
  now: () => new Date("2026-01-01T00:00:00Z"),
  idSeed: 1, // the id stream replays from here
});

const r = await t.runOp(issue, { plan: "pro" });
// `r.value.id` is the same string on every run of this test, on every machine.
// They are still ordinary ids — sortable, unique within the run — just replayed.
```

Pass `idSeed` per call — `t.runOp(issue, input, { idSeed: 1 })` — when only one
operation needs a predictable id; the seed is put back when that call finishes.
Repeated calls resume that seed's cursor in this harness; using the harness's
own seed continues its active stream. Replay the same ids in a fresh empty
store. A seeded replay against an injected database with pre-existing
application rows refuses with `testCtx/id-seed-populated`; clean test data
explicitly. The harness never erases injected data.

Two bounds are worth knowing before you reach for it. The stream is
**process-wide**, so run one seeded harness at a time rather than two in
parallel. And it does not touch `created_at`/`updated_at`: those are still
Postgres's. With both doors open, everything in a returned row is reproducible
except the `timestamps` columns.

### Seed the fixtures

`t.build.<r>()` and `t.arb.<r>()` use a deterministic, bounded search, not
uncontrolled randomness. Without a seed, successive calls advance a
process-local sequence; they do not return one constant fixture.
`t.arb.product({ seed: 7 })` is how you get a _different_ schema-valid row
without getting an unpredictable one, so a loop over seeds covers a spread of
shapes and every failure reproduces from the seed alone:

<!-- @conformance:skip reason=fragment form=local-context context=t -->

```ts
for (const seed of [1, 2, 3, 4, 5]) {
  const r = await t.ctx.data.product.create(t.arb.product({ seed }));
  // a failure here names the seed; re-run that one seed to get the exact row back
  assert(r.ok, `seed ${seed} produced a row the write path rejected`);
}
```

**Assert only what you override.** The generated values are structurally valid
with no domain meaning, and which value a seed produces is free to change when
you upgrade — `t.build.product({ name: "Widget" })` then asserting on `name` is
stable, asserting on the generated `sku` is not. Seeding buys you reproducible
_variety_, not a fixture you can pin.

Supply constrained fields with `t.build.<r>({ ... })`. Your overrides are
applied **before** the remaining fields are generated, so a field with a custom
refinement need not be generatable on its own. A nested override replaces the
whole field, not individual nested keys. The complete merged record still goes
through your schema, including cross-field refinements: an invalid override
throws an error naming the resource and rejected paths rather than returning
invalid data.

The built-in Zod string formats, string length/case/prefix/suffix/include checks
and numeric formats/bounds/multiples have deterministic seeds. A scalar `dbType`
annotation can also supply a native storage-syntax seed, but does not install
extensions or replace your schema's value validation. Adapter-specific codecs
and arbitrary custom constraints are not solved by fixture generation. Use an
explicit valid override for your domain value and exercise it through the real
write path.

### The single-connection false green

PGlite is **one** connection, so two "concurrent" transactions serialize. A lost
update, a double mint, or a non-locking read-before-write passes green on PGlite
and ships the race. Copy this three-piece pattern:

<!-- @conformance:ts imports= -->

```ts
// concurrency.test.ts — armed by an env-gated REAL Postgres, visibly skipped otherwise.
// Gate on the SAME `DATABASE_URL` main.ts uses, so the teeth run against the real database
// whenever one is wired — no second env var to remember.
const PG_URL = Deno.env.get("DATABASE_URL");
Deno.test(
  { name: "two connections cannot double-mint", ignore: !PG_URL },
  async () => {
    // bind TWO real clients (const a = postgres(PG_URL!), b = postgres(PG_URL!)), wrap each in postgresDb,
    // interleave the racing halves, and await a.end() and b.end() in finally…
  },
);
```

1. **Gate on an env var** — a default `deno test` shows it _ignored_, a visible
   skip rather than a silent green.
2. **Arm it in CI** with a Postgres service container, so it bites on every
   push.
3. **Write one for every read-then-write** — check-then-insert, a counter bump,
   a rollup re-stamp. That read needs `FOR UPDATE` or a unique index; only two
   connections prove it.

`hazelnut add resource <module>/<name> --ops <op>` emits a failing test stub per
operation, so an unwritten test fails loudly.

## 12. The verification envelope

`hazelnut verify` is a core verb. It checks _discipline_ — how the code is
written — against the structural invariant roster. It is not a test run:
generate with principles, verify with rules. **Every build serves that rung**:

```sh
hazelnut verify ./app.ts
```

The rung every build runs is the **structural** one — a fold over the model your
declarations compose to. A core report ends with the subjects that rung did
_not_ look at, so a clean run never reads as more than it is.
[`cli/verify.md`](./cli/verify.md) is the reference.

### What a read answer tells a cache {#read-cache}

A `find` of a `versioning` resource answers with an `ETag`. Pass it to
`If-Match` on PATCH or DELETE. On a resource with API projections, the find ETag
is an opaque validator for the selected JSON and row revision. Mutation ETags
and find ETags on resources without an API projection carry the numeric row
revision; a global singleton also carries its incarnation.

Send `If-None-Match` with the tag for the representation you hold and a `find`
answers `304 Not Modified` with no body when your copy is current. Weak tags
(`W/`) and lists of tags are supported for stable versioned reads; tags compare
by their exact opaque text. The wildcard `*` checks only whether a visible
representation exists, even without versioning or for no-store reads; its 304
does not establish that a cached copy is current. The 304 is decided after the
row gate and response validation, so a row you may not read answers `404` as it
always did — never a `304` that would tell you it exists. A find that projects a
rollup, an encrypted field, or a vector column answers `Cache-Control: no-store`
and does not honor specific `If-None-Match` tags. The `ETag` carries the row
revision for `If-Match` on the write. Those columns can change without that
version changing, so a tag-based 304 could hand back a stale body; the wildcard
remains an existence check only.

Apps with API versions include `Hazelnut-Version` in `Vary` on application GET,
HEAD and QUERY responses. The header is also present on the default response. A
cached numeric find tag gets a fresh response when the resource has API
projections. Clients can save the new ETag and pass it through unchanged for
reads and writes.

For cache refresh with the typed client, call
`find(id, { ifNoneMatch: savedTag, withEtag: true, withStatus: true })`. On a
successful Result, check `value.status`. A `200` carries the fresh `value.row`
and its `etag` for a versioned resource. A `304` means the saved representation
is still current when you sent its tag. A wildcard only checks existence. The
status stays outside the row, so this also works when a projection has its own
`notModified` field.

An `If-Match` tag with a representation hash is compared with the complete
current representation under the write's row lock. Send the same API version
used to read it; a tag from a different projection or a historical
representation can fail even when the row revision is unchanged. A numeric
`If-Match` is the framework's revision-only compare-and-set extension. Version
projections must be pure: a callback that changes its output for the same row
can make a previously read tag fail comparison.

An intermediary can use it too, which is why a resource with a `rowPolicy` or
`scope` answers `Cache-Control: private, no-store` and `Vary: Authorization` on
every GET read (list, find, views, file-grant) and on QUERY. HEAD is answered by
that same GET handler and is cacheable, so it carries the same headers. RFC
10008 defines QUERY as cacheable, so those headers are not limited to GET. The
first asks a shared cache to abstain; the second does not ask — it puts the
credential in the cache key, so two bearers cannot collide on one entry even in
front of a cache that ignores the first. `GET /tasks/:id` and
`GET /workflows/:name/:id` are caller-specific too, so they answer the same
`Cache-Control: private, no-store` and `Vary: Authorization`, including a 404.
Cookie-authenticated EventSource requests use the `Cookie` header. The
EventSource door answers `Cache-Control: no-store`. `Vary: Authorization`
separates callers using the `Authorization` header on actor-dependent reads. API
version negotiation adds its own axis independently.

## 13. Operating in production

[Deploying](./DEPLOY.md) is the full path. The operational surface:

- **`GET /health`** — public, shallow liveness probe, no database call.
- **`GET /ready`** — the deep readiness sibling: a database probe, a Postgres
  version check (`pg-version` when below the floor), and the outbox drain-loop's
  health. The independent deep-probe budget is 5000 ms, capped further by
  `http.requestTimeoutMs` when set. With waiting work, a previously active drain
  quiet for more than 60000 ms, or a backlog head older than 300000 ms, returns
  503 `relay-stalled`. A never-started loop has no quiet-time failure. A
  `pause-relay` hold suppresses only lag-age failure, not a dead drain; a live
  held relay stays 200 `{status:"ready"}` — it is not a `/ready` slug. Point the
  orchestrator's readiness check here and its liveness check at `/health`.
- **`GET /version`** — the gated build-identity half, opt-in via
  `version: { gate: PermKey }` (`import type { PermKey } from "hazelnut"`) and
  deny-by-default. The identity and the 403 both answer
  `Cache-Control: private, no-store` and `Vary: Authorization`.
- **Outbox backpressure** — `defineConfig({ outbox: { maxReadyBacklog } })` sets
  the ready-row threshold (50 000 by default; `false` disables it). The source
  valve compares a cached count, refreshed after `outbox.gaugeTtlMs`
  milliseconds (2 000 by default). A stale count below the threshold can let a
  burst pass before refresh; overlapping producers can also pass the same
  below-threshold count, so this is backpressure rather than a strict global
  cap. Lower `gaugeTtlMs` for fresher checks; `0` recounts on each attempt. When
  the cached count reaches the threshold, the valve recounts before refusing, so
  drained work can proceed. A refusal returns `timeout` and rolls back the
  operation. The half-threshold warning uses the same cached count. The backlog
  alarm adds a fresh ready-row count to the lag query on each relay tick while
  the threshold is enabled; it includes successors blocked behind an earlier
  event. `/ready` checks drain-loop liveness and lag age, not this count. A row
  still retrying (not yet in `_outbox_dead`) keeps message-wide `last_error` /
  `last_error_kind` on `_outbox` and per-consumer details on `_outbox_retry`, so
  one fan-out failure cannot overwrite its sibling's diagnostic. Retry with an
  idempotency key once the relay drains; `false` disables the valve.
- **`hazelnut relay <app>`** — drains the outbox and routes runtime alarms
  (dead-letter depth, relay liveness, the backlog watermark, model-derived
  asserts) into your alarm sink. In `--loop` mode, `--interval` is the wait
  between passes (default 1s) and `--health-port <n>` serves the worker's own
  `GET /healthz`, the headless sibling of `/ready`. Without `--loop` both have
  no effect, but a malformed value is still refused.

  **A separate relay process needs its own seams.** `app.ts` carries none, so an
  app with `file()`, `vector` or `encrypted` fields exports a factory the CLI
  threads in — `storage`, `embed`, and `kms` respectively. A `file()`-only app
  looks like this; a `vector` field adds `embed`, an `encrypted` field adds
  `kms`:

  <!-- @conformance:ts imports=localDriver -->

  ```ts
  // relay.ts
  export const relaySeams = () => ({
    storage: localDriver({
      dir: Deno.env.get("FILES_DIR")!,
      serveBase: "/files",
    }),
  });
  ```

  Without it, `hazelnut relay` refuses at startup and names the missing seam. A
  single-process deployment needs none.
- **`hazelnut redrive <app> [--topic <t>] [--limit <n>]`** — dead-letter
  recovery. After fixing a poison batch, move the dead-lettered records back for
  the standing relay to re-process. `--topic` resurrects one stream; `--limit`
  re-drives in chunks.
- **`hazelnut rotate-key <app> --from <old-version> [--to <new-version>] --new-key-env <VAR> --old-key-env <VAR>`**
  — re-wrap encrypted data keys under a new master key. `--to` defaults to `v2`.
  Serve through it with `rotatingAppKeyKms` from `hazelnut/crypto` holding both
  keys; the [`rotate-key` page](./cli/rotate-key.md) walks the whole sequence. A
  later rotation off `v2` names the next version with `--to`. It exits 1 while
  the scan finds a cell naming or possibly needing the old version or a row
  could not be rotated, and reports rows a concurrent write changed mid-pass;
  re-run it until it exits 0. Its completion count reports what its separate
  scan pages observed; stop old-key writers and repeat the scan before relying
  on envelope absence. It does not authorize deleting that key material while an
  equality blind index or a tamper-evident ledger still needs historical MACs.
  `rotate-key` does not re-stamp those historic values, so it cannot determine
  when that custody key may be deleted. Delete it anyway and the rows it signed
  can never be recomputed again: a chain check reports each of them exactly as
  it reports a rewritten row. A retired signing key turns your own ledger into
  an alarm you cannot clear, so treat key retention as part of the retention
  policy for the ledger itself, not as a separate cleanup. When several
  equality-MAC versions are configured, writes that change a unique encrypted
  equality value refuse with `encrypted/unique-rotation` until
  `hazelnut equality-cutover` records the canonical version. Retaining the old
  key keeps existing values readable. It does not make the unique write safe.
- **`hazelnut equality-cutover <app> --to <canonical-version> [--key-env <key-version>=<ENV>]...`**
  — canonicalize equality tokens for every resource that has a unique equality
  field. The plan counts the rows. With `--execute`, name the canonical key and
  every historical envelope key using `--key-env`, for example
  `--key-env v2=ENCRYPTION_KEY --key-env
  v1=ENCRYPTION_KEY_PREVIOUS`. The
  command takes the same resource write lock as normal equality writes, decrypts
  and re-stamps the complete corpus in one transaction, checks
  full/composite/partial uniqueness, then records a completed marker. A bad
  envelope, changed row, missing key, or duplicate rolls back that resource and
  leaves no marker. It does not re-wrap envelopes or authorize deleting any key:
  run `rotate-key` and the relevant retention checks separately.
- **`hazelnut run-workflow <name> <app>`** — run a declared `defineWorkflow`.

  **Those four change your datastore, so none of them acts until you say
  `--execute`.** Run one bare and you get a plan: how many dead-lettered jobs
  would move and under which topics, how many rows would be re-wrapped off which
  key version, which workflow steps would resume from the journal and which
  would fire for real. The plans make no writes. Both key-operation plans skip
  their key flags. Loading the app can read its own key configuration. App-key
  rotation uses `--new-key-env` and `--old-key-env` on execution. Equality
  cutover uses repeated `--key-env` flags on execution.

  Read the redrive plan before you run it. `--execute` moves listed corpses from
  `_outbox_dead` back onto `_outbox` for the standing relay to re-process — it
  does not itself re-send mail, webhooks, or provider calls. The move deletes
  the dead-letter row that recorded the attempt count and the error, so after
  the move neither is answerable from your database. Scope it with `--topic`
  when you only meant to recover one stream. A redriven message gets a fresh
  `id` — the one your webhook body carries as its idempotency key — because the
  original is still fenced against re-delivery to any consumer that already
  succeeded. If a receiver actually processed the failed delivery and you never
  saw its 2xx (a dropped response, not a failed call), redrive resends under a
  new id your receiver cannot recognize as a repeat; dedup on your own business
  key inside the payload for anything a double-send would harm. A corpse whose
  event fanned to multiple subscribers is DEFERRED (left in `_outbox_dead`,
  never lost) instead of moved when a sibling subscriber is still unresolved —
  redriving it now could double-deliver that sibling once its own retry also
  finishes. Both the plan and `--execute` name any deferred corpse; re-run once
  the sibling resolves. A legacy dead-letter row with `schema_version = NULL`
  predates payload versioning and is restored as version 1, the original
  unversioned-event floor.
- **`hazelnut unstick-workflow <app> --workflow <id> --step <stepId>`** — a
  crashed step's claim self-heals once its lease lapses; this forces that NOW,
  for the operator who already knows the prior runner is dead and does not want
  to wait. `--execute` lands it (bare: the plan). Force a claim that is
  genuinely still live and a non-idempotent step runs twice — the plan says so
  explicitly every time it would.

  There is no `unstick-webhook` or `unstick-cron` because there is nothing to
  force: a workflow step is the one substrate with a lease that outlives the
  process holding it, so a crash mid-step leaves a claim only a forced expiry
  clears. A queue/webhook consumer and a cron tick claim their row inside one
  database transaction — a crash rolls that transaction back, so the claim is
  already gone by the time anyone could look for it. A webhook stuck in retry is
  not a lease problem; it is the outbox's dead-letter path, and `redrive` above
  already covers it.
- **Metrics** — compose `recordMetricsSink(collector)` into your log-sink chain,
  installed with `setLogSink`, for the rate / errors-by-kind / duration trio per
  operation, and bring your own registry behind the `MetricsCollector` port.
  `memoryMetricsCollector()` is the development floor. These three are
  deliberately off the barrel — import them by path:

  <!-- @conformance:ts imports=memoryMetricsCollector,MetricsCollector,recordMetricsSink -->

  ```ts
  import {
    memoryMetricsCollector,
    type MetricsCollector,
    recordMetricsSink,
  } from "hazelnut/runtime/observe-derive.ts";
  ```
- **The read-path deadline is yours to set.** The framework floors only the
  **write** path — every write transaction gets a 30-second statement timeout
  unless the operation declares its own `deadlineMs`. The default read path
  carries no per-statement deadline, so a pathological query under load can hold
  pool connections. Set a pool-level `statement_timeout` on the connection you
  hand to `createApp` (for example `?options=-c statement_timeout=10s` on the
  DSN). That is the deployment's obligation, not an automatic floor. These SQL
  limits rely on the database engine enforcing them: PGlite can retain the
  setting without interrupting a blocking WASM query, which can also stall
  JavaScript timers. Check actual timeout and rollback behavior over live
  Postgres as described under **Testing**, rather than treating an in-memory
  setting check as a deadline guarantee.

### Changing the API shape

Two edits look similar and are not. Adding a field to a resource's `schema`
grows what its read routes return — every read names its `columns`, so a feature
you enable cannot widen the wire by itself. Turning a FEATURE on does not: the
column it adds is stored and stays off the wire until you name it in `columns`.
So a feature you enable to fix a data problem never surprises a client.

**`defineVersion`** is how a breaking wire change lands without breaking live
callers: you declare the new shape as a version rather than editing the old one
in place, and both are served while callers migrate. What counts as breaking is
not a judgement call — [Versioning](./VERSIONING.md) states it per surface.

Send the wire pin in the request's `Hazelnut-Version` header, not in the URL or
the package import. When the app declares API versions, selection works as
follows:

<!-- version-selection:begin -->

| Request pin                          | Selection / response                                                                                                        |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| absent                               | Current shape unless a per-consumer default selects a pin; opted-in routes echo the effective version.                      |
| exact                                | The declared pin; echoed in `Hazelnut-Version-Resolved` when a per-consumer default is configured.                          |
| non-exact date-shaped (`YYYY-MM-DD`) | Newest declared date-shaped pin at-or-before it, including for a future date; echo that pin in `Hazelnut-Version-Resolved`. |
| unresolvable                         | Unknown non-date pin or date before the oldest declared date pin: HTTP 400, `validation`, never silent fallback to current. |

<!-- version-selection:end -->

A selected pin with no projection for the addressed resource leaves that
resource's current shape unchanged. An app with no API versions does not apply
this header gate. Wire pins select API projections; package pins select the
framework version installed in your app.

<!-- version-card:begin -->

| `defineVersion` key | Contract                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `version`           | The client's `Hazelnut-Version` pin.                                                                                          |
| `resource`          | The resource whose shape is projected; the name must resolve.                                                                 |
| `expose`            | Current redacted row → pinned read shape; cannot un-redact data.                                                              |
| `up`                | Optional pinned write → current input transform, validated against the current schema. PATCH must only return touched fields. |
| `defaults`          | Current fields merged underneath the transformed CREATE body, never PATCH.                                                    |
| `example`           | Representative pinned input used to check that the transform supplies required current fields at boot.                        |
| `input`             | Optional pinned request schema; validated before the transformed body is validated against current.                           |
| `fields`            | Current fields the read transform uses; protected from migration drops while the declaration remains.                         |
| `enums`             | Per-field `known`, `map`, and `tolerant` coverage for current enum values an old reader can receive.                          |
| `lossless`          | Author's round-trip assertion, not a boot proof. Use with `up` and test your transforms directly.                             |
| `deprecated`        | ISO date announced through the HTTP `Deprecation` header.                                                                     |
| `sunset`            | ISO date announced through the HTTP `Sunset` header, not an automatic cutoff.                                                 |

<!-- version-card:end -->

Past either announcement date the version keeps serving and holding its
migration field lock until its `defineVersion` is removed. Unlike an op,
`defineVersion` has no `replacedBy` key.

## 14. CLI reference

Each core verb is in the map below. A row that links into [`cli/`](./cli/new.md)
has a reference page; `help`, `install`, `ops`, `relay`, `redrive`,
`rotate-key`, `equality-cutover`, `run-workflow`, and `unstick-workflow` are
named here and in the rundown / Deploying sections that use them. Every verb
takes a closed set of flags: pass one it does not take and it exits 2 naming the
flag and listing the ones it does take, before anything runs. A typo (`--jsonn`)
or a guess (`--dry-run` where `launch` takes `--print`) refuses instead of
quietly doing something else, so a script never has to check whether a flag
landed.

The map:

| Verb                                                                                      | Purpose                                                                          |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `hazelnut help`                                                                           | list the verbs this build serves (`--help`, `-h`)                                |
| [`hazelnut new <name>`](./cli/new.md)                                                     | scaffold a runnable app                                                          |
| [`hazelnut add`](./cli/add.md)                                                            | add a module or a resource, and register it                                      |
| [`hazelnut doctor`](./cli/doctor.md)                                                      | environment checkup                                                              |
| [`hazelnut verify <app>`](./cli/verify.md)                                                | run the structural rung over your composed model                                 |
| [`hazelnut migrate <app>`](./cli/migrate.md)                                              | schema diff, apply, reset                                                        |
| [`hazelnut launch <app>`](./cli/launch.md)                                                | least-privilege supervised serve                                                 |
| [`hazelnut mcp stdio\|gateway`](./cli/mcp.md)                                             | emit an MCP transport entry                                                      |
| [`hazelnut relay <app>`](./cli/relay.md)                                                  | drain the outbox and route alarms                                                |
| [`hazelnut redrive <app>`](./cli/redrive.md)                                              | dead-letter recovery (plan; `--execute` lands it)                                |
| [`hazelnut rotate-key <app> --from <v> [--to <v>] …`](./cli/rotate-key.md)                | re-wrap encrypted data keys (`--execute` lands it)                               |
| [`hazelnut equality-cutover <app> --to <v> …`](./cli/equality-cutover.md)                 | atomically canonicalize unique equality tokens (`--execute` lands it)            |
| [`hazelnut run-workflow <name> <app>`](./cli/run-workflow.md)                             | run a declared workflow (`--execute` lands it)                                   |
| [`hazelnut unstick-workflow <app> --workflow <id> --step <s>`](./cli/unstick-workflow.md) | force-reclaim a stuck step claim (`--execute` lands it)                          |
| [`hazelnut install --from <checkout>`](./cli/install.md)                                  | copy that tree's `src/` into `./.hazelnut/modules/` (omits `tests/` directories) |
| [`hazelnut ops <app>`](./cli/ops.md)                                                      | operator levers: pause, cap, outbox backlog and hold                             |

## Where to go next

- **[Deploying](./DEPLOY.md)** — the one documented path to production.
- **[Versioning](./VERSIONING.md)** — what a version number promises.
- **[Glossary](./GLOSSARY.md)** — one concept, one name.

## HTTP pagination and validation diagnostics

GET and QUERY collection reads default to at most 100 rows when you omit
`limit`. The response remains an array. To read the whole collection, follow
`Hazelnut-Next-Cursor`: pass it as `?after=<cursor>` on GET or
`{ "after":
"<cursor>" }` on QUERY, retaining the original filter and
projection. Include all cursor key fields unchanged in the final response
projection (normally `id`); if you hide or transform them, use `offset` instead.
Every page fetches one extra row, so an exactly full terminal page has no false
cursor. `Hazelnut-Has-More` always reports whether another row was found. Offset
requests with more rows also get `Hazelnut-Next-Offset`; keyset requests cannot
infer a safe offset when a projection withholds their cursor. The typed client's
`{withCursor:true}` exposes `hasMore`, `nextOffset` and `nextCursor` on the
returned array when available. Explicit smaller limits still work; larger limits
are capped at 100. Unpaged repository and `ctx.data` reads retain their existing
behavior.

An explicit `offset`, including zero, never generates a cursor. A long sort-key
value can also make a generated cursor exceed the 8,192-character bound; that
page still returns its rows and `Hazelnut-Has-More`, with `Hazelnut-Next-Offset`
when the request did not use `after`. Continue by offset, or use a smaller
sortable key. If an `after` page withholds its next cursor, restart by offset;
its keyset position does not establish a safe offset.

A cursor is an opaque continuation tuple, **unsigned and without a TTL**. It has
no HMAC, issuance registry, or binding to filter values; it is not an
authorization capability. Treat it as untrusted input and keep using the
returned token with the original query. `cursor/malformed` refuses invalid
encoding, nesting deeper than the JSON nesting wall, invalid/NULL key tuples, or
incompatible ordering keys, not every well-formed continuation. It does not
authenticate issuance. Row policy and scope are re-applied on each page.

A GET read answers only the query parameters it reads: a list reads `where`,
`limit`, `offset` and `after`; a single-row read reads `where`; a view reads
`input`; `/events/:topic` reads none. Any other parameter — a typo such as
`?limti=1`, a tracking tag, a cache buster — is a 400 `validation` that names
it, rather than a 200 that quietly ignored the filter you meant.

When upgrading from a version that returned every row for an omitted HTTP limit,
migrate full-collection callers to this pagination walk. An unchanged caller can
now receive only the first page.

HTTP/MCP schema-input failures use fixed messages without dynamic Zod issue
paths/messages or HTTP `issues` arrays. Keep handling HTTP 400 or MCP's
`validation` tool result; MCP still directs you to re-fetch `tools/list` and
retry. Update code that parses issue details or error text. Reproduce a failing
input locally to debug the schema instead of expecting its dynamic details on
the wire. A handler-output schema mismatch remains HTTP 500 / `internal` and
logs a fixed failure message. Explicit application logging and custom errors
remain the application's responsibility.

For graceful HTTP shutdown, call `app.stopHttpStreams?.()` before awaiting
`server.shutdown()`. The generated main then clears the poll timer, awaits the
relay tick already in progress, and waits for retained scheduler dispatches
after unregistering callbacks. After exit, pending rows remain in a persistent
outbox for another relay pass. SIGTERM and SIGINT start this sequence. A
repeated signal forces exit. For the request-body limit, see
[Deployment shutdown](./DEPLOY.md#shutdown). A standalone router exposes
`stopStreams()` for the same stream lifecycle. The relay CLI finishes its
current pass on either signal.
