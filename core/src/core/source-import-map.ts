export interface SourceImportMap {
  readonly base: string;
  readonly expandPackagePrefixes?: boolean;
  readonly imports?: Readonly<Record<string, string>>;
  readonly scopes?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

function importEntries(
  bindings: Readonly<Record<string, string>>,
  expand: boolean | undefined,
): [string, string][] {
  const entries = Object.entries(bindings);
  if (!expand) return entries;
  for (const [key, target] of Object.entries(bindings)) {
    if (key.endsWith("/") || Object.hasOwn(bindings, `${key}/`)) continue;
    if (typeof target !== "string" || target.endsWith("/")) continue;
    const prefix = /^(jsr:|npm:)\/?(.+)$/.exec(target);
    if (prefix) entries.push([`${key}/`, `${prefix[1]}/${prefix[2]}/`]);
  }
  return entries;
}

const normalize = (specifier: string, from: string): string =>
  /^(?:\.|\/|[a-z][\w+.-]*:)/i.test(specifier)
    ? new URL(specifier, from).href
    : specifier;

/** Resolve a static import. A workspace puts member imports in directory scopes above the root map. */
export function resolveSourceImport(
  specifier: string,
  referrer: string,
  maps: readonly SourceImportMap[],
): string | null {
  const normalized = normalize(specifier, referrer);
  const root = maps.at(-1);
  if (!root) return normalized.startsWith("#") ? null : normalized;
  const scopes = [
    ...maps.slice(0, -1).map(({ base, imports, expandPackagePrefixes }) => ({
      url: new URL("./", base).href,
      base,
      bindings: imports ?? {},
      expandPackagePrefixes,
    })),
    ...Object.entries(root.scopes ?? {}).map(([key, bindings]) => ({
      url: new URL(key, root.base).href,
      base: root.base,
      bindings,
      expandPackagePrefixes: root.expandPackagePrefixes,
    })),
  ].filter(({ url }) =>
    referrer === url || (url.endsWith("/") && referrer.startsWith(url))
  )
    .sort((a, b) => b.url.length - a.url.length);
  const groups = Map.groupBy(scopes, ({ url }) => url);
  for (
    const group of [
      ...groups.values(),
      [{
        base: root.base,
        bindings: root.imports ?? {},
        expandPackagePrefixes: root.expandPackagePrefixes,
      }],
    ]
  ) {
    const match = group.flatMap(({ base, bindings, expandPackagePrefixes }) =>
      importEntries(bindings, expandPackagePrefixes).map(([key, target]) => ({
        key: normalize(key, base),
        target,
        base,
      }))
    ).filter(({ key }) =>
      normalized === key || (key.endsWith("/") && normalized.startsWith(key))
    ).sort((a, b) =>
      b.key.length - a.key.length
    )[0];
    if (match) {
      if (typeof match.target !== "string") return null;
      if (normalized !== match.key && !match.target.endsWith("/")) return null;
      return normalize(
        match.target + normalized.slice(match.key.length),
        match.base,
      );
    }
  }
  return normalized.startsWith("#") ? null : normalized;
}
