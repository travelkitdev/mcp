import {
  RESOURCE_TYPES,
  type CatalogRecord,
  type CatalogSnapshot,
  type Category,
  type RecordLinks,
  type RecordOfType,
  type ResourceType,
} from "./types.js";

export type SearchOptions = {
  /** Restrict to these record types. Default: all. */
  types?: readonly ResourceType[];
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

const WEIGHTS = { name: 8, alias: 6, tag: 4, category: 3, provider: 3, summary: 1 } as const;

function indexRecord(record: CatalogRecord, providerName: string | undefined): IndexedField[] {
  const fields: IndexedField[] = [
    { tokens: tokenize(record.name), weight: WEIGHTS.name },
    { tokens: record.tags.flatMap(tokenize), weight: WEIGHTS.tag },
    { tokens: record.categories.flatMap(tokenize), weight: WEIGHTS.category },
    { tokens: tokenize(record.summary), weight: WEIGHTS.summary },
  ];
  if (record.type === "provider")
    fields.push({ tokens: record.aliases.flatMap(tokenize), weight: WEIGHTS.alias });
  if (providerName) fields.push({ tokens: tokenize(providerName), weight: WEIGHTS.provider });
  return fields;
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
      const terms = [...new Set(tokenize(query))];
      if (terms.length === 0) return [];
      const types = new Set(opts.types ?? RESOURCE_TYPES);
      const hits: SearchHit[] = [];
      for (const { record, fields } of index) {
        if (!types.has(record.type)) continue;
        let score = 0;
        for (const term of terms) {
          const s = termScore(term, fields);
          if (s === 0) {
            score = 0;
            break;
          }
          score += s;
        }
        if (score > 0) hits.push({ record, score });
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
