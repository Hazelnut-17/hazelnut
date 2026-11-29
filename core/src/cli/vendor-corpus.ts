import { relative, resolve } from "node:path";
import type { Violation } from "../core/verifier-contract.ts";
import { deriveBlocks, fingerprint } from "../core/verifier-contract.ts";
import type { VendorCorpusReport } from "./hazelnut-io.ts";

export function withoutVerifiedVendor(
  sources: Record<string, string>,
  root: string,
  vendor: VendorCorpusReport | undefined,
): Record<string, string> {
  if (!vendor?.identical.size) return sources;
  return Object.fromEntries(
    Object.entries(sources).filter(([path]) =>
      !vendor.identical.has(resolve(root, path))
    ),
  );
}

export function vendorCorpusFindings(
  vendor: VendorCorpusReport | undefined,
  root: string,
): Violation[] {
  return (vendor?.retained ?? []).sort((a, b) => a.path.localeCompare(b.path))
    .map(({ path, status, upstream }) => {
      const at = {
        file: relative(root, path).replaceAll("\\", "/"),
        startLine: 1,
      };
      const id = status === "modified"
        ? "verify/vendor-locally-modified"
        : "verify/vendor-provenance-unknown";
      const responsible = { kind: "unknown" as const, why: id };
      return {
        id,
        rung: "static",
        blocks: deriveBlocks("static", { concern: "hygiene" }),
        phase: "pre-ship",
        at,
        responsible,
        source: "verify",
        fingerprint: fingerprint({ id, at, responsible }),
        fixHint: {
          kind: "text",
          guidance: status === "modified"
            ? "Keep this local patch in scope, or restore the upstream file."
            : "For a JSR dependency, record the lock-bound metadata with doctor --record-vendor-integrity.",
        },
        message: status === "modified"
          ? `Local bytes differ from ${upstream}. This file remains in Verify's app-source checks.`
          : "Verify could not prove this file matches the upstream dependency. It remains in the app-source checks.",
      };
    });
}
