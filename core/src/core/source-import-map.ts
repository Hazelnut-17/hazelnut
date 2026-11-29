export interface SourceImportMap {
  readonly base: string;
  readonly imports?: Readonly<Record<string, string>>;
  readonly scopes?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

const normalize = (specifier: string, from: string): string =>
  /^(?:\.|\/|[a-z][\w+.-]*:)/i.test(specifier)
    ? new URL(specifier, from).href
    : specifier;

/** Resolve a static import against the configured maps, with member layers first. */
export function resolveSourceImport(
  specifier: string,
  referrer: string,
  maps: readonly SourceImportMap[],
): string | null {
  const normalized = normalize(specifier, referrer);
  const scopes = maps.flatMap(({ base, scopes }) =>
    Object.entries(scopes ?? {}).map(([key, bindings]) => ({
      url: new URL(key, base).href,
      base,
      bindings,
    }))
  ).filter(({ url }) =>
    referrer === url || (url.endsWith("/") && referrer.startsWith(url))
  )
    .sort((a, b) => b.url.length - a.url.length);
  const groups = Map.groupBy(scopes, ({ url }) => url);
  for (
    const group of [
      ...groups.values(),
      maps.map(({ base, imports }) => ({ base, bindings: imports ?? {} })),
    ]
  ) {
    const match = group.flatMap(({ base, bindings }) =>
      Object.entries(bindings).map(([key, target]) => ({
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
      if (normalized !== match.key && !match.target.endsWith("/")) return null;
      return normalize(
        match.target + normalized.slice(match.key.length),
        match.base,
      );
    }
  }
  return normalized.startsWith("#") ? null : normalized;
}
