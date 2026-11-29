/** Offline byte attribution for Deno's native vendor directory. */
import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { findDenoConfigUpward, readDoctorWorkspaceRoot } from "./app-walk.ts";
import { stripJsoncComments } from "./framework-literals.ts";

export const VENDOR_EVIDENCE_DIR = ".hazelnut-integrity";

interface VendorLayout {
  readonly root: string;
  readonly lock: string | undefined;
}

export interface VendorProof {
  readonly upstream: string;
  readonly digest: string;
}

export interface NativeVendor {
  readonly root: string;
  readonly realRoot: string | undefined;
  readonly proofs: ReadonlyMap<string, VendorProof | null>;
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function readJson(path: string): Record<string, unknown> {
  try {
    return object(JSON.parse(Deno.readTextFileSync(path)));
  } catch {
    return {};
  }
}

function digest(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function sha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function parseConfig(text: string): Record<string, unknown> {
  try {
    return object(JSON.parse(stripJsoncComments(text)));
  } catch {
    return {};
  }
}

function vendorLayout(dir: string): VendorLayout | undefined {
  const config = findDenoConfigUpward(dir);
  if (!config?.text) return;
  const workspace = readDoctorWorkspaceRoot(config.dir);
  const settings = parseConfig(workspace?.text ?? config.text);
  if (settings.vendor !== true) return;
  const root = workspace
    ? dirname(resolve(config.dir, workspace.path))
    : config.dir;
  const lock = settings.lock;
  const path = typeof lock === "string" ? lock : object(lock).path;
  return {
    root: join(root, "vendor"),
    lock: lock === false
      ? undefined
      : resolve(root, typeof path === "string" ? path : "deno.lock"),
  };
}

function packagePins(lock: Record<string, unknown>) {
  return Object.entries(object(lock.jsr)).flatMap(([key, value]) => {
    const pkg = /^(@[a-z0-9_-]+\/[a-z0-9_-]+)@([0-9][a-zA-Z0-9.+-]*)$/
      .exec(key);
    const checksum = object(value).integrity;
    return pkg && sha256(checksum)
      ? [{
        prefix: `https://jsr.io/${pkg[1]}/${pkg[2]}`,
        checksum,
      }]
      : [];
  });
}

// Deno 2.9 derives vendor filenames from URL path parts, keeping them short
// and distinct on case-insensitive filesystems. Only map recognized sources.
const WINDOWS_NAMES = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
const KNOWN_SUFFIX = /\.(?:js|ts|jsx|tsx|mts|mjs|json|wasm)$/i;
const SOURCE_SUFFIX =
  /\.(?:d\.mts|d\.cts|d\.ts|tsx|jsx|mts|cts|mjs|cjs|js|ts)$/i;
const FORBIDDEN = /[?<>:*|\\"'/]/;

function vendorFilename(part: string, extension?: string): string {
  if (
    part && new TextEncoder().encode(part).length <= 30 &&
    !part.startsWith("#") && !part.endsWith(".") &&
    !/[A-Z]/.test(part) && !FORBIDDEN.test(part) &&
    (extension
      ? KNOWN_SUFFIX.test(part) && part.endsWith(extension)
      : !KNOWN_SUFFIX.test(part) && !WINDOWS_NAMES.test(part))
  ) return part;
  let prefix = [...part.split("?")[0]!].slice(0, 20).join("")
    .replace(/[?<>:*|\\"'/]/g, "_").toLowerCase();
  if (extension && prefix.endsWith(extension)) {
    prefix = prefix.slice(0, -extension.length);
  }
  const hash = digest(part);
  return prefix
    ? `#${prefix}_${hash.slice(0, 5)}${extension ?? ""}`
    : `#${hash.slice(0, 7)}${extension ?? ""}`;
}

function vendorPath(specifier: string): string | undefined {
  let url: URL;
  try {
    url = new URL(specifier);
  } catch {
    return;
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username || url.password || url.hash
  ) return;
  const pathname = url.pathname; // windows-portability:allow-http (protocol-checked remote URL segments)
  const extension = SOURCE_SUFFIX.exec(pathname)?.[0].toLowerCase();
  // Extensionless remotes depend on response headers. Keep them in scope
  // until their physical attribution can be established.
  if (!extension) return;
  const host = url.hostname.replaceAll("_", "%5f");
  const port = url.port ? `_port_${url.port}` : "";
  const authority = host.length + port.length > 250
    ? `#${digest(url.host)}`
    : host + port;
  const folder = url.protocol === "https:" ? authority : `http_${authority}`;
  const parts = pathname.slice(1).split("/");
  const leaf = parts.pop()!;
  return [
    vendorFilename(folder),
    ...parts.map((part) => vendorFilename(part)),
    vendorFilename(leaf + url.search, extension),
  ].join("/");
}

/** Load evidence bound to the app's lock, never make a network request. */
export function readNativeVendor(dir: string): NativeVendor | undefined {
  const layout = vendorLayout(dir);
  if (!layout) return;
  let realRoot: string | undefined;
  try {
    const path = Deno.realPathSync(layout.root);
    if (path === join(Deno.realPathSync(dirname(layout.root)), "vendor")) {
      realRoot = path;
    }
  } catch { /* No readable native directory is available. */ }
  const proofs = new Map<string, VendorProof | null>();
  const lock = layout.lock ? readJson(layout.lock) : {};
  const modules = object(readJson(join(layout.root, "manifest.json")).modules);
  const add = (upstream: string, checksum: string) => {
    const headers = object(object(modules[upstream]).headers);
    // Deno retains content-type headers when the path alone does not
    // establish the physical suffix. Do not guess through those overrides.
    if (
      Object.hasOwn(headers, "content-type") ||
      Object.hasOwn(headers, "location")
    ) return;
    const path = vendorPath(upstream);
    if (!path) return;
    const prior = proofs.get(path);
    if (
      prior === null ||
      (prior && (prior.upstream !== upstream || prior.digest !== checksum))
    ) {
      proofs.set(path, null);
    } else {
      proofs.set(path, { upstream, digest: checksum });
    }
  };
  for (const [url, checksum] of Object.entries(object(lock.remote))) {
    if (sha256(checksum)) add(url, checksum);
  }
  for (const pin of packagePins(lock)) {
    try {
      const raw = Deno.readFileSync(join(
        layout.root,
        VENDOR_EVIDENCE_DIR,
        `${pin.checksum}.json`,
      ));
      if (digest(raw) !== pin.checksum) continue;
      const manifest = object(
        object(JSON.parse(new TextDecoder().decode(raw))).manifest,
      );
      for (const [name, entry] of Object.entries(manifest)) {
        const checksum = object(entry).checksum;
        if (
          name.startsWith("/") && !name.startsWith("//") &&
          !name.split("/").some((part) => part === "." || part === "..") &&
          typeof checksum === "string" && checksum.startsWith("sha256-") &&
          sha256(checksum.slice(7))
        ) add(pin.prefix + name, checksum.slice(7));
      }
    } catch { /* Missing or invalid metadata does not exclude any files. */ }
  }
  return { root: layout.root, realRoot, proofs };
}

export function nativeVendorRelative(
  vendor: NativeVendor,
  file: string,
): string | undefined {
  const path = relative(vendor.root, resolve(file));
  return path && !isAbsolute(path) && path !== ".." &&
      !path.startsWith(`..${sep}`)
    ? path.split(sep).join("/")
    : undefined;
}

export function classifyNativeVendor(
  vendor: NativeVendor,
  path: string,
  file: string,
  bytes: Uint8Array,
): { status: "identical" | "modified" | "unknown"; upstream?: string } {
  const proof = vendor.proofs.get(path);
  if (!proof || !vendor.realRoot) return { status: "unknown" };
  try {
    if (Deno.realPathSync(file) !== join(vendor.realRoot, path)) {
      return { status: "unknown" };
    }
  } catch {
    return { status: "unknown" };
  }
  return {
    status: digest(bytes) === proof.digest ? "identical" : "modified",
    upstream: proof.upstream,
  };
}

/** Explicit online setup for portable lock-bound evidence. */
export async function recordNativeVendorIntegrity(
  dir: string,
): Promise<number> {
  const layout = vendorLayout(dir);
  if (!layout?.lock) throw new Error("enable vendor and a Deno lockfile first");
  const lock = readJson(layout.lock);
  if (!Object.hasOwn(lock, "version")) {
    throw new Error(`cannot read Deno lockfile '${layout.lock}'`);
  }
  const root = await Deno.realPath(layout.root);
  if (root !== join(await Deno.realPath(dirname(layout.root)), "vendor")) {
    throw new Error("the native vendor directory resolves to another path");
  }
  const evidence = join(root, VENDOR_EVIDENCE_DIR);
  await Deno.mkdir(evidence, { recursive: true });
  if (await Deno.realPath(evidence) !== evidence) {
    throw new Error("the vendor evidence directory resolves to another path");
  }
  let ready = 0;
  for (const pin of packagePins(lock)) {
    const destination = join(evidence, `${pin.checksum}.json`);
    try {
      if (digest(await Deno.readFile(destination)) === pin.checksum) {
        ready++;
        continue;
      }
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
    const url = `${pin.prefix}_meta.json`;
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (digest(bytes) !== pin.checksum) {
      throw new Error(`metadata for ${pin.prefix} does not match deno.lock`);
    }
    const temporary = `${destination}.${crypto.randomUUID()}.tmp`;
    try {
      await Deno.writeFile(temporary, bytes, { createNew: true });
      await Deno.rename(temporary, destination);
    } finally {
      await Deno.remove(temporary).catch(() => {});
    }
    ready++;
  }
  return ready;
}
