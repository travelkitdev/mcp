import {
  RESOURCE_TYPES,
  type CatalogRecord,
  type CatalogSnapshot,
  type Category,
  type RecordLinks,
  type RecordOfType,
  type ResourceType,
} from "./types.js";

export const AUTH_FILTERS = ["none", "api-key", "oauth2", "basic", "other"] as const;
export type AuthFilter = (typeof AUTH_FILTERS)[number];

export const HOSTING_FILTERS = ["remote", "hosted", "local", "both"] as const;
export type HostingFilter = (typeof HOSTING_FILTERS)[number];

export type SearchOptions = {
  /** Restrict to these record types. Default: all. */
  types?: readonly ResourceType[];
  /** Filter by authentication type ('none', 'api-key', 'oauth2', 'basic', 'other'). */
  auth?: AuthFilter;
  /** Filter by category id (e.g. 'flights', 'lodging'). */
  category?: string;
  /** Filter MCP records by hosting mode ('remote'/'hosted', 'local', 'both'). */
  hosting?: HostingFilter;
  /** Maximum hits (default 20). */
  limit?: number;
};

export type SearchHit = { record: CatalogRecord; score: number };

export type FilterOptions<T extends ResourceType = ResourceType> = { type?: T };

export type Catalog = {
  readonly snapshot: CatalogSnapshot;
  /** Published records in catalog order (type, then slug). */
  readonly records: readonly CatalogRecord[];
  readonly categories: readonly Category[];
  /** Record by id (`mcp:kiwi-com-mcp`). */
  get(id: string): CatalogRecord | undefined;
  byType<T extends ResourceType>(type: T): RecordOfType<T>[];
  /** Records listing the category id (`flights`), optionally of one type. */
  byCategory(categoryId: string, opts?: FilterOptions): CatalogRecord[];
  /** Records whose `providerId` is the provider (slug `kiwi-com` or id `provider:kiwi-com`). */
  byProvider(provider: string, opts?: FilterOptions): CatalogRecord[];
  /** Case- and accent-insensitive search over name, tags, categories, provider and summary. */
  search(query: string, opts?: SearchOptions): SearchHit[];
  /** Page and JSON URLs of a record. */
  links(record: CatalogRecord | string): RecordLinks | undefined;
  /** Attribution line: "<record name>: TravelKit (<page url>), CC BY 4.0". */
  attribution(record: CatalogRecord | string): string | undefined;
};

/** Lower-case, strip accents, split on anything that is not a letter or digit. */
export function tokenize(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

type IndexedField = { tokens: string[]; weight: number };

const WEIGHTS = {
  name: 8,
  alias: 6,
  tag: 4,
  category: 3,
  provider: 3,
  synthetic: 2.5,
  summary: 2,
  description: 1.5,
  notes: 1,
} as const;

const STOP_WORDS = new Set([
  "the",
  "for",
  "with",
  "a",
  "an",
  "to",
  "in",
  "of",
  "and",
  "or",
  "on",
  "by",
  "is",
  "are",
]);

const KEYLESS_PHRASE_RE =
  /\b(?:no\s+api\s+keys?|no\s+keys?|no-key|without\s+(?:an?\s+)?(?:api\s+)?keys?|keyless|zero\s+keys?|zero-key|no\s+auth(?:entication)?)\b/gi;

function recordAuthType(record: CatalogRecord): string | null {
  if (record.type === "mcp" || record.type === "api") {
    return record.auth?.type ?? null;
  }
  return null;
}

function matchesHosting(record: CatalogRecord, hosting: HostingFilter): boolean {
  if (record.type !== "mcp" || !record.hosting) return false;
  if (hosting === "remote" || hosting === "hosted") {
    return record.hosting === "hosted" || record.hosting === "both";
  }
  if (hosting === "local") {
    return record.hosting === "local" || record.hosting === "both";
  }
  return record.hosting === "both";
}

function indexRecord(record: CatalogRecord, providerName: string | undefined): IndexedField[] {
  const fields: IndexedField[] = [
    { tokens: tokenize(record.name), weight: WEIGHTS.name },
    { tokens: record.tags.flatMap(tokenize), weight: WEIGHTS.tag },
    { tokens: record.categories.flatMap(tokenize), weight: WEIGHTS.category },
    { tokens: tokenize(record.summary), weight: WEIGHTS.summary },
  ];

  if (record.description) {
    fields.push({ tokens: tokenize(record.description), weight: WEIGHTS.description });
  }
  if (record.type === "provider") {
    fields.push({ tokens: record.aliases.flatMap(tokenize), weight: WEIGHTS.alias });
  }
  if (providerName) {
    fields.push({ tokens: tokenize(providerName), weight: WEIGHTS.provider });
  }

  const synthetic: string[] = [];
  const noteTokens: string[] = [];

  // Helpful category synonyms so natural-language terms like "hotel" match "lodging".
  if (record.categories.includes("lodging")) {
    synthetic.push("hotel", "hotels", "stays", "accommodation");
  }
  if (record.categories.includes("flights")) {
    synthetic.push("flight", "air", "airline");
  }
  if (record.categories.includes("car-rental")) {
    synthetic.push("car", "rental", "vehicle");
  }

  if (record.type === "mcp") {
    if (record.auth?.type) {
      synthetic.push(...tokenize(record.auth.type));
      if (record.auth.type === "none") {
        synthetic.push("no-key", "nokey", "keyless", "free", "unauthenticated");
      }
    }
    if (record.auth?.notes) {
      noteTokens.push(...tokenize(record.auth.notes));
    }
    if (record.hosting) {
      synthetic.push(record.hosting);
      if (record.hosting === "hosted" || record.hosting === "both") {
        synthetic.push("remote", "hosted");
      }
      if (record.hosting === "local" || record.hosting === "both") {
        synthetic.push("local", "stdio");
      }
    }
    if (record.endpoint?.toLowerCase().includes("mock.travelkit.dev")) {
      synthetic.push("mock", "sandbox");
    }
    if (record.capabilities) {
      if (record.capabilities.search) synthetic.push("search");
      if (record.capabilities.booking) synthetic.push("booking", "book");
      if (record.capabilities.payments) synthetic.push("payments", "payment");
      if (record.capabilities.affiliateLinks) synthetic.push("affiliate");
    }
    if (record.pricing?.model === "free") {
      synthetic.push("free");
    }
  } else if (record.type === "api") {
    if (record.auth?.type) {
      synthetic.push(...tokenize(record.auth.type));
    }
    if (record.auth?.notes) {
      noteTokens.push(...tokenize(record.auth.notes));
    }
    if (record.operations.length > 0) {
      synthetic.push(...record.operations.flatMap(tokenize));
    }
    if (record.sandbox?.available) {
      synthetic.push("sandbox", "test", "testing");
    }
    if (record.sandbox?.notes) {
      noteTokens.push(...tokenize(record.sandbox.notes));
    }
    if (record.mock) {
      synthetic.push("mock", "sandbox", "demo", "test");
      if (record.mock.baseUrl.toLowerCase().includes("mock.travelkit.dev")) {
        synthetic.push("travelkit");
      }
    }
    if (record.baseUrl?.toLowerCase().includes("mock.travelkit.dev")) {
      synthetic.push("mock", "sandbox");
    }
    if (record.pricing?.model === "free") {
      synthetic.push("free");
    }
  }

  if (synthetic.length > 0) {
    fields.push({ tokens: [...new Set(synthetic.flatMap(tokenize))], weight: WEIGHTS.synthetic });
  }
  if (noteTokens.length > 0) {
    fields.push({ tokens: [...new Set(noteTokens)], weight: WEIGHTS.notes });
  }

  return fields;
}

function parseQuery(query: string): { terms: string[]; inferredAuthNone: boolean } {
  const inferredAuthNone = KEYLESS_PHRASE_RE.test(query);
  KEYLESS_PHRASE_RE.lastIndex = 0;
  const cleaned = inferredAuthNone ? query.replace(KEYLESS_PHRASE_RE, " ") : query;
  const rawTokens = [...new Set(tokenize(cleaned))];
  const filtered = rawTokens.filter((t) => !STOP_WORDS.has(t));
  const terms = filtered.length > 0 ? filtered : rawTokens;
  return { terms, inferredAuthNone };
}

/** Score of one query term against a field: exact token 1, prefix 0.5. */
function termScore(term: string, fields: IndexedField[]): number {
  let best = 0;
  for (const f of fields)
    for (const t of f.tokens) {
      const s = t === term ? f.weight : t.startsWith(term) ? f.weight / 2 : 0;
      if (s > best) best = s;
    }
  return best;
}

function providerKey(provider: string): string {
  return provider.startsWith("provider:") ? provider : `provider:${provider}`;
}

/** Wrap a snapshot with lookup and search helpers. Pure; works in any JavaScript runtime. */
export function createCatalog(snapshot: CatalogSnapshot): Catalog {
  const records = snapshot.records;
  const byId = new Map(records.map((r) => [r.id, r]));
  const index = records.map((r) => ({
    record: r,
    fields: indexRecord(r, r.providerId ? byId.get(r.providerId)?.name : undefined),
  }));
  const resolve = (r: CatalogRecord | string) => (typeof r === "string" ? byId.get(r) : r);
  const typed = (list: CatalogRecord[], type?: ResourceType) =>
    type ? list.filter((r) => r.type === type) : list;

  return {
    snapshot,
    records,
    categories: snapshot.categories,
    get: (id) => byId.get(id),
    byType: <T extends ResourceType>(type: T) =>
      records.filter((r): r is RecordOfType<T> => r.type === type),
    byCategory: (categoryId, opts = {}) =>
      typed(
        records.filter((r) => r.categories.includes(categoryId)),
        opts.type,
      ),
    byProvider: (provider, opts = {}) =>
      typed(
        records.filter((r) => r.providerId === providerKey(provider)),
        opts.type,
      ),
    search(query, opts = {}) {
      const { terms, inferredAuthNone } = parseQuery(query);
      const effectiveAuth = opts.auth ?? (inferredAuthNone ? "none" : undefined);
      const categoryFilter = opts.category?.trim().toLowerCase() || undefined;
      const hostingFilter = opts.hosting;
      const hasAnyFilter =
        effectiveAuth !== undefined ||
        categoryFilter !== undefined ||
        hostingFilter !== undefined;

      if (terms.length === 0 && !hasAnyFilter) return [];

      const types = new Set(opts.types ?? RESOURCE_TYPES);
      const hits: SearchHit[] = [];

      for (const { record, fields } of index) {
        if (!types.has(record.type)) continue;
        if (effectiveAuth !== undefined && recordAuthType(record) !== effectiveAuth) continue;
        if (
          categoryFilter !== undefined &&
          !record.categories.some((c) => c.toLowerCase() === categoryFilter)
        ) {
          continue;
        }
        if (hostingFilter !== undefined && !matchesHosting(record, hostingFilter)) continue;

        if (terms.length === 0) {
          hits.push({ record, score: 1 });
          continue;
        }

        let rawScore = 0;
        let matchedTerms = 0;
        for (const term of terms) {
          const s = termScore(term, fields);
          if (s > 0) {
            matchedTerms += 1;
            rawScore += s;
          }
        }

        if (matchedTerms > 0) {
          const coverage = matchedTerms / terms.length;
          const coverageTier = matchedTerms === terms.length ? 100 : matchedTerms * 10;
          const score = Math.round((rawScore * coverage + coverageTier) * 100) / 100;
          hits.push({ record, score });
        }
      }

      hits.sort((a, b) => b.score - a.score || a.record.name.localeCompare(b.record.name, "en"));
      return hits.slice(0, Math.max(0, opts.limit ?? 20));
    },
    links: (r) => {
      const record = resolve(r);
      return record ? snapshot.links[record.id] : undefined;
    },
    attribution: (r) => {
      const record = resolve(r);
      const links = record && snapshot.links[record.id];
      return record && links ? `${record.name}: TravelKit (${links.page}), CC BY 4.0` : undefined;
    },
  };
}
