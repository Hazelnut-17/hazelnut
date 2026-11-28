# Quickstart

> **Tutorial** — for a developer who has never used Hazelnut. Follow it in
> order; every step is verifiable before you move on. Roughly fifteen minutes.

You will end with a backend that serves HTTP, answers an agent over MCP, and
keeps its schema in a real database — derived from one declaration you write
yourself.

Nothing here needs a database installed, an account, or an API key.

## Before you start

You need [Deno](https://deno.com) 2.x. Check it:

```sh
deno --version
```

Hazelnut pins exact versions and commits `deno.lock`: a bump is always a
deliberate act. Read the release body before you take one. A PATCH has no
Breaking section and does not ask you to edit; a MINOR or MAJOR may.

## 1. Create the app

Acquire Hazelnut from the registry. Those flags are what `new` needs — write
under the current directory, warm the lock, optionally `git init`. They are not
the serve path: after this step, `deno task dev` / `deno task start` never use
`-A`.

```sh
deno run --allow-read --allow-write=. --allow-env --allow-run=deno,deno.exe,git --allow-net jsr:@hazelnut/core/cli new my-app
cd my-app
```

On Windows — including git-bash — Deno's process PATH often drops `.deno\bin`,
so a named `--allow-run=deno` cannot resolve. Use a bare `--allow-run`:

```sh
deno run --allow-read --allow-write=. --allow-env --allow-run --allow-net jsr:@hazelnut/core/cli new my-app
cd my-app
```

The specifier names no version on purpose. Deno declines to install a release
published in the last 24 hours, so a pinned-to-newest command fails for a day
after every release; unpinned, you get the newest release that has cleared that
window. `new` prints the version it resolved and writes that exact version into
the app, so the app is still bound to one named release. The scaffold template
carries `minimumDependencyAge: 0` only during INIT's cache warm, and
`hazelnut new` removes it after `deno.lock` is written, before handing over the
app.

If you want a version published in the last day — you are reading its pages the
morning it shipped — that wall is an opt-out, not a rule. Write a `deno.json`
holding `{ "minimumDependencyAge": 0 }` first, then pass it to the command with
`-c deno.json`; the setting has to reach Deno before it resolves the specifier,
and there is no app config yet for it to be read from. `0` is the value: `"0s"`
is refused, because the field takes minutes, an RFC 3339 datetime, or an ISO
8601 duration. A warm JSR metadata cache can still resolve yesterday's latest;
if `new` printed an older version than these pages, re-run with
`--reload --no-lock` on that same command.

If you already have the framework tree on disk, run the CLI from that tree
instead:

```sh
deno run --allow-read --allow-write=. --allow-env --allow-run=deno,deno.exe,git --allow-net src/cli/hazelnut-core.ts new my-app
```

```sh
deno run --allow-read --allow-write=. --allow-env --allow-run --allow-net src/cli/hazelnut-core.ts new my-app
```

The CLI pins the published version or the tree it was run from, so the app you
get is bound to the exact framework it was generated against — the pin is
written into `deno.json`, and `deno.lock` is committed beside it. It writes a
complete, runnable project: `hazelnut.config.ts`, `app.ts`, `main.ts`,
`deno.json` with every dependency pinned, `app.test.ts`, `.env.example`, a
`Dockerfile`, `drizzle/` (the first migration), and the repository hygiene
files. You write none of that.

## 2. Declare a resource

A resource is one `defineResource` call. Hazelnut derives its TypeScript types
and Postgres table at boot, by composition. Resource operations use one shared
pipeline; HTTP routes and MCP tools appear only when declared, and agent tools
are curated one operation at a time. No code is generated to disk, and there is
no watcher.

Create `note.resource.ts`:

<!-- @conformance:resource -->

```ts
import { defineResource } from "hazelnut";
import { z } from "zod";

export const note = defineResource({
  name: "note",
  schema: z.object({
    title: z.string(),
    body: z.string(),
    owner_id: z.string(), // who this note belongs to — the column the row rule narrows on
  }),
  features: { timestamps: true, versioning: false }, // timestamps maintained for you;
  // `versioning: false` STATES that last-write-wins is right for a note. There is no default — boot refuses
  // a resource that says nothing, because the framework cannot tell a counter from a draft.
  // WHICH ROWS, per caller. Two callers holding the same grant must not see each other's notes, so the
  // rule narrows on the row's own owner — and that is safe for an unauthenticated request by construction:
  // it arrives as an ANONYMOUS actor, which owns nothing, so the same conjunct matches no row. A bare
  // column name IS the ownership rule; the column is checked against the schema above.
  rowPolicy: "owner_id",
  http: {
    list: { policy: "policy", columns: ["id", "title", "owner_id"] },
    find: { policy: "policy", columns: ["id", "title", "owner_id"] },
  }, // reads name the wire; no write route is mounted in this tutorial
  mcp: {
    // the agent surface: curated one operation at a time. `find` is mounted on http above and is
    // deliberately NOT here — opening a route publishes no tool.
    list: { describe: "List notes.", shape: ["id", "title"] },
  },
});
```

This tutorial mounts row-protected HTTP reads and exposes one MCP list tool.
`hazelnut new --example` also shows a caller-owned write, but it uses a custom
operation that stamps `owner_id` from the authenticated actor; a raw CRUD create
must not be described as caller-owned when the request can choose that column.
See [Custom operations](./rundown.md) before adding writes of your own.

**A row rule answers "which rows", not "may they in".** The permission already
decided whether the caller reaches the route; the row rule decides what they see
once there. A rule shaped `can(actor, "note:list") ? all() : none()` answers the
first question twice and the second one never — every grantee reads every other
grantee's notes — so boot refuses it and names the two answers: narrow on the
row (above), or return `shared()` (import it from `hazelnut/query`) when the
rows really are the same for everyone who gets this far (`shared(<condition>)`
when that is a fixed subset rather than the whole table).
`features: { scope: true }` is not a third answer: it partitions tenants, so two
callers inside one tenant get the identical scope conjunct and it separates them
by nothing.

Four fields carry the whole declaration:

- **`schema`** — your Zod object. The types and the database columns both derive
  from it, so they cannot disagree.
- **`rowPolicy`** — which ROWS a guarded read returns. The rule above is "you
  see the notes you own, and no others": it narrows on the row's own `owner_id`,
  so two callers holding the same grant never meet. A read route carries no
  permission gate of its own, so this IS the gate. Write the function form
  instead once the rule is more than ownership — and when you do, remember that
  what narrows is the conjunct, not a test for a signed-in caller: put a bare
  `all()` behind `actor ?` and it narrows nobody, because an unauthenticated
  request arrives carrying an anonymous actor, not nothing.
- **`http`** — which routes mount, and how each is guarded. `"policy"` is
  deny-by-default: a write needs the permission (`note:create`), and a read
  returns only the rows `rowPolicy` admits. A verb you omit does not mount at
  all.
- **`mcp`** — what an agent may see. Only what you list here becomes a tool; the
  surface is curated, never automatic.

There is one other setting, `"public"`: the permission gate is open (anonymous
may call). A declared `rowPolicy` still narrows which rows come back. Serving
every row to every caller means `"public"` **and** no narrowing rule — section 2
of the [rundown](./rundown.md) works that case through as its one
counter-example.

**A read returns exactly the columns you name — nothing else.** A short-form
`"policy"` / `"public"` on `list`/`find` boot-refuses: every wire-serializing
read must declare a positive projection. `timestamps: true` put `created_at` and
`updated_at` in the table, and neither is on the wire until you list it. That is
the rule, not an oversight: switching a feature on moves storage, never your
public shape, so nothing you turn on later can widen what a client already
parses. Name the whole response in `columns` on each read verb:

<!-- @conformance:skip reason=fragment form=object-member shape=resource -->

```ts
http: {
  list: { policy: "policy", columns: ["id", "title", "created_at"] },
  find: { policy: "policy", columns: ["id", "title"] },
},
```

Now `GET /notes` returns exactly those three keys while `find` returns two — the
two read verbs project independently. The list is positive: it names everything
served, so a column you forget is a column no client sees. An `mcp` `shape` may
only name keys already on that list — extras are dropped, not widened. Omit
`shape` and the agent rides the same `columns`. One column is added rather than
mirrored: on a resource with `versioning`, the agent's reads carry `version`
whether or not `columns` names it, because the update and delete tools need that
precondition and MCP has no ETag header to carry it. Boot refuses a name that is
not a column of the table, refuses one you also marked `sensitive` (that field
is dropped from every response, so promising it would be a lie), and refuses a
`shape` array that drops `version` from a `versioning` resource's `list`/`find`.

Filters and ordering are bounded by the same fields the read delivers: HTTP
`?where=` and QUERY `filter` use that verb's `columns`; MCP list `filter` and
`sort` use the delivered list columns narrowed by its optional `shape` (and the
MCP `version` token when present). A field omitted from the response cannot be
probed through matching rows or ordering. To filter on it, include it in the
projection; if it must remain hidden, make that decision in server-side logic.
Limited and offset HTTP GET/QUERY pages (and limited/offset `ctx.data` list
reads) default to ascending `id` order so cursor continuation matches the rows
returned. Unpaged reads do not promise an order. HTTP has no arbitrary sort
parameter.

Register it in `hazelnut.config.ts`: import `note` from `./note.resource.ts`,
then add it to `resources: [...]`.

(`deno task add resource` scaffolds into a **module** —
`add resource <module>/<name>` — so it comes in later, once you have one.
Section 4 of the [rundown](./rundown.md) covers modules.)

**Three declaration verbs are all you need today.** `defineResource`, plus
`defineConfig` and `createApp` — and the scaffold already wrote the last two.
(`all` and `none` are not declaration verbs; they are the two nullary answers of
the condition algebra `rowPolicy` returns, and `can` is the permission question
it asks.) Every other `define*` waits until you have a reason for it.

The `mcp` block put a tool on `POST /mcp`. Entries that serve the app's tools
require an explicit MCP posture **before the first serve**. This includes
`deno task dev`, which boots the same served app. Add one line to
`hazelnut.config.ts` next to the `resources` array:

<!-- @conformance:skip reason=fragment form=object-member shape=core-config -->

```ts
mcp: { allowedOrigins: [], gate: null },
```

Two decisions, and they answer different questions. `allowedOrigins` is WHICH
BROWSER may reach the door — an empty list closes it to every page and leaves
headless agents, which send no `Origin` at all, untouched. `gate` is WHO MAY
REACH the door at all: Hazelnut reads only the size-capped JSON-RPC envelope
first, so it can preserve a valid request id on refusal; the permission still
applies to the whole door, handshake included.

`null` is not silence. Absence is what boot refuses; a written `null` is the
open door, declared on purpose — "this app serves anonymous agents, and I meant
it". That is what you are building here, and the next section calls the door
with no credentials to prove it. An app whose agents carry their own credentials
writes a permission instead (`gate: "note:list"`), and that is worth doing,
because `tools/list` returns the curated tools visible to that identity, with
their full input schemas — the same shape `/openapi.json` is not served ungated.
`hazelnut new --example` writes `gate: null` because it wires no auth resolver;
each write tool still has its own policy and stays hidden from ANON. Add real
auth before replacing that posture with an identity-based gate.

[The agent door](./agent-door.md) works the whole posture through — the gate,
the Origin list, the per-identity tool filter, and confirmation on anything
destructive.

Before the first CI run, update the committed migration for the resource you
just added:

```sh
deno task migrate generate
```

`new` wrote the initial migration for the empty app; it does not include your
new `note` declaration. `generate` writes SQL and a snapshot for review without
connecting to or changing a database. Commit the new `drizzle/` directory with
the declaration. Repeat this preparation after schema edits. Development PGlite
still syncs its in-memory schema at boot; that does not refresh migration
history.

Then run the complete app gate:

```sh
deno task ci
```

The standard scaffold can run CI offline after its dependency cache is warm. On
a fresh runner, run this task with registry access and retain the Deno cache.

## 3. Serve it

```sh
deno task dev
```

The development server uses an in-memory Postgres (PGlite) and syncs the schema
at boot, so there is nothing to install or migrate yet. `deno task dev` asks for
that database explicitly, by setting `HAZELNUT_DEV=1`. Run `main.ts` yourself
with neither `HAZELNUT_DEV=1` nor a `DATABASE_URL` and it refuses to start —
that is deliberate, and it is what stops a deployment that lost its database url
from quietly serving an empty in-memory one.

### The agent door

Ask the door what it carries. No handshake, no credentials — you wrote
`gate: null` for exactly this:

```sh
curl -s localhost:8000/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

One tool comes back: **`app__note__list`**, carrying the `describe` you wrote
and an input schema derived from the declaration. Two things are missing from
that list, and each is a rule worth knowing:

- **`find` is absent** because you did not list it under `mcp:`. It is mounted
  on HTTP; opening a route publishes no tool. The agent surface is curated one
  operation at a time.
- **No write tool appears** because this tutorial did not declare one under
  `mcp:`. The `--example` scaffold does declare `create_mine` and `clone`; those
  custom operations stamp ownership from the authenticated actor and remain
  hidden from ANON until an auth resolver grants their permissions.

Those are two different mechanisms — what you exposed, and what this caller may
see — and [The agent door](./agent-door.md) works both through.

### The human door

The same declaration, no second stack:

```sh
curl localhost:8000/health    # {"status":"ok"}
curl localhost:8000/notes     # []
```

That `[]` is the `rowPolicy` answering, not an empty table: the curl carries no
credentials, so it is the anonymous caller, and the anonymous caller sees no
rows. Wire auth and the same route starts returning them — and the agent tool
above narrows by that same rule, because it is one declaration and one pipeline.

All of this derived from the declaration you wrote:

| Route         | What it is                          |
| ------------- | ----------------------------------- |
| `GET /notes`  | typed list, narrowed by `rowPolicy` |
| `GET /health` | liveness probe                      |
| `POST /mcp`   | the agent surface                   |

The OpenAPI document is a declaration too, and this scaffold does not make it:
`GET /openapi.json` answers **404** until you write `openapi: { … }` in
`hazelnut.config.ts`. `hazelnut new --example` writes the GATED form
(`openapi: { gate: "widget:list" }`) so the document is there and closed. The
open form exists — `openapi: { public: true }` — and `hazelnut launch`, the
command that serves your app in production, refuses to start while a document is
ungated, so publishing one is always a deliberate act.

## 4. What comes next

Reach for more only when a real need appears:

- **[Rundown](./rundown.md)** — the practical guide: custom operations, authz,
  modules, events and background work, the seams you wire yourself.
- **[Deploying](./DEPLOY.md)** — the one documented path to production.
- **[CLI reference](./cli/new.md)** — every verb, its flags, and what it
  refuses.
- **[`hazelnut verify`](./cli/verify.md)** — check your declarations against an
  invariant roster: a missing policy, a feature switched on whose column was
  never derived, a module reaching outside the dependencies it declares. Every
  build serves it. A core report ends with what that rung did not look at.
