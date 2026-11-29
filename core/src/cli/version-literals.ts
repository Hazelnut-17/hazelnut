import {
  collectFrameworkVersionLiterals,
  describeMixedFrameworkVersions,
} from "../core/framework-literals.ts";
import { fingerprint, type Violation } from "../core/verifier-contract.ts";

/** Published framework pins across project files that name more than one
 *  version — a half-upgraded app whose task line still runs the old CLI. Ship-blocks live in
 *  `deno lint` (ci step 1, current plugin) as well as this fold, because a leftover task is
 *  the old CLI and cannot gate itself. Core-safe: no capability-module import. */
export function versionLiteralViolations(
  denoJson: string | undefined,
  sources: Readonly<Record<string, string>> = {},
  unreadable: readonly string[] = [],
  configName = "deno.json",
): Violation[] {
  const texts: Record<string, string> = { ...sources };
  if (denoJson !== undefined) texts[configName] = denoJson;
  const versions = collectFrameworkVersionLiterals(texts);
  const mixed = describeMixedFrameworkVersions(versions);
  const skipped = unreadable.length === 0
    ? null
    : `${
      unreadable.join(", ")
    } could not be read; a framework pin there was not checked`;
  const message = mixed === null
    ? skipped
    : skipped === null
    ? mixed
    : `${mixed}; ${skipped}`;
  if (message === null) return [];
  const unreadOnly = mixed === null;
  const alignPins =
    "align the published framework versions in the listed files";
  const file = unreadOnly
    ? unreadable[0]!
    : denoJson !== undefined
    ? configName
    : [...versions.values()].flatMap((paths) => [...paths]).sort()[0]!;
  const at = { file, startLine: 1 };
  const responsible = {
    kind: "unknown" as const,
    why: unreadOnly
      ? "a pin-coherence file could not be read"
      : "this tree names more than one published framework version",
  };
  return [{
    id: "version/projection-fresh",
    rung: "runtime-assert",
    // deriveBlocks("runtime-assert") is advisory (a runtime assert normally surfaces post-ship); a
    // half-upgraded version literal is caught pre-ship, on a tree that has not shipped yet, so it hard-gates.
    // An unreadable pin seat is the same gate: a clean report over a file the scan never opened is not a verdict.
    blocks: "ship",
    phase: "pre-ship",
    at,
    responsible,
    message,
    fixHint: {
      kind: "text",
      guidance: unreadOnly
        ? "make the listed paths readable and re-run"
        : skipped === null
        ? `${alignPins}, then re-run`
        : `make the unreadable paths readable and ${alignPins}, then re-run`,
    },
    fingerprint: fingerprint({
      id: "version/projection-fresh",
      at,
      responsible,
    }),
    source: "verify",
  }];
}
