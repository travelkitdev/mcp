// GENERATED from the TravelKit catalog schemas. Do not edit manually.

/** A published `mcp` record (/catalog/v1/mcp/<slug>.json). Unknown facts are null. */
export type McpRecord = {
  id: string;
  slug: string;
  type: "mcp";
  name: string;
  summary: string;
  description: string | null;
  categories: string[];
  tags: string[];
  providerId: string | null;
  sources: Array<{
    url: string;
    label: string;
    kind:
      | "official-docs"
      | "repository"
      | "official-registry"
      | "announcement"
      | "pricing-page"
      | "terms"
      | "community"
      | "other";
    accessedAt: string;
  }>;
  repositoryUrl: string | null;
  license: string | null;
  status: "active" | "beta" | "deprecated" | "archived" | null;
  publication: "draft" | "published";
  verification: {
    status: "unverified" | "source-verified" | "tested";
    lastVerifiedAt: string | null;
    verifiedBy: string | null;
    evidence: Array<{
      kind: "pr" | "test-run" | "source-check";
      url: string;
      date: string;
    }>;
    notes: string | null;
  };
  createdAt: string;
  updatedAt: string;
  relatedIds: string[];
  faq: Array<{
    question: string;
    answer: string;
    source: string | null;
  }> | null;
  seo: {
    title?: string;
    description?: string;
  } | null;
  sponsored?: {
    active: boolean;
    label?: string;
    sponsorName?: string;
    url?: string;
    disclosure?: string;
  };
  origin: "official" | "community";
  officialRegistry: {
    name: string;
    version: string | null;
    remotes: {
      type: string;
      url: string;
    }[];
    packages: Array<{
      registryType: string;
      identifier: string;
      version: string | null;
    }>;
    retrievedAt: string;
  } | null;
  transports: Array<"stdio" | "streamable-http" | "sse"> | null;
  hosting: "hosted" | "local" | "both" | null;
  endpoint: string | null;
  auth: {
    type: "none" | "api-key" | "oauth2" | "other" | null;
    notes: string | null;
    source: string | null;
  };
  tools: Array<{
    name: string;
    description: string | null;
    readOnly: boolean | null;
    inputSchema: Record<string, unknown> | null;
    source: string;
  }> | null;
  install: Array<{
    client: "claude-code" | "codex" | "cursor" | "generic";
    method: "command" | "config-json" | "config-toml" | "url";
    snippet: string;
    source: string;
    verifiedAt: string;
  }>;
  capabilities: {
    search: boolean | null;
    booking: boolean | null;
    payments: boolean | null;
    affiliateLinks: boolean | null;
  };
  pricing: {
    model: "free" | "freemium" | "paid" | "contact-sales" | null;
    notes: string | null;
    source: string | null;
  };
  rateLimits: {
    notes: string;
    source: string;
  } | null;
  security: {
    notes: string | null;
    scopes: string[] | null;
  };
  dataSource?: "official-api" | "scraping" | "browser-automation" | "static-dataset" | null;
  envVars?: Array<{
    name: string;
    required: boolean;
    secret?: boolean;
    description: string | null;
    source?: string;
  }>;
  releaseHistory?: Array<{
    version: string;
    releasedAt: string | null;
    summary?: string | null;
    url?: string;
    source: string;
  }>;
  alternatives: string[];
  officialOriginJustification?: string | null;
};

/** A published `skill` record (/catalog/v1/skill/<slug>.json). Unknown facts are null. */
export type SkillRecord = {
  id: string;
  slug: string;
  type: "skill";
  name: string;
  summary: string;
  description: string | null;
  categories: string[];
  tags: string[];
  providerId: string | null;
  sources: Array<{
    url: string;
    label: string;
    kind:
      | "official-docs"
      | "repository"
      | "official-registry"
      | "announcement"
      | "pricing-page"
      | "terms"
      | "community"
      | "other";
    accessedAt: string;
  }>;
  repositoryUrl: string | null;
  license: string | null;
  status: "active" | "beta" | "deprecated" | "archived" | null;
  publication: "draft" | "published";
  verification: {
    status: "unverified" | "source-verified" | "tested";
    lastVerifiedAt: string | null;
    verifiedBy: string | null;
    evidence: Array<{
      kind: "pr" | "test-run" | "source-check";
      url: string;
      date: string;
    }>;
    notes: string | null;
  };
  createdAt: string;
  updatedAt: string;
  relatedIds: string[];
  faq: Array<{
    question: string;
    answer: string;
    source: string | null;
  }> | null;
  seo: {
    title?: string;
    description?: string;
  } | null;
  sponsored?: {
    active: boolean;
    label?: string;
    sponsorName?: string;
    url?: string;
    disclosure?: string;
  };
  origin: "first-party" | "third-party";
  audience: "agent" | "developer";
  version: string;
  path: string;
  dependencies: Array<{
    kind: "mcp" | "api" | "tool" | "skill";
    ref: string;
    required: boolean;
  }>;
  compatibility: Array<{
    client: "claude-code" | "codex" | "cursor";
    installPath: string;
    source: string;
  }>;
  examplePrompts: string[];
  inputs: string | null;
  outputs: string | null;
  requiresAuthoritativeSources: boolean;
  evals: string[];
  reviewedRef?: {
    commit: string;
    reviewedAt: string;
  };
};

/** A published `api` record (/catalog/v1/api/<slug>.json). Unknown facts are null. */
export type ApiRecord = {
  id: string;
  slug: string;
  type: "api";
  name: string;
  summary: string;
  description: string | null;
  categories: string[];
  tags: string[];
  providerId: string | null;
  sources: Array<{
    url: string;
    label: string;
    kind:
      | "official-docs"
      | "repository"
      | "official-registry"
      | "announcement"
      | "pricing-page"
      | "terms"
      | "community"
      | "other";
    accessedAt: string;
  }>;
  repositoryUrl: string | null;
  license: string | null;
  status: "active" | "beta" | "deprecated" | "archived" | null;
  publication: "draft" | "published";
  verification: {
    status: "unverified" | "source-verified" | "tested";
    lastVerifiedAt: string | null;
    verifiedBy: string | null;
    evidence: Array<{
      kind: "pr" | "test-run" | "source-check";
      url: string;
      date: string;
    }>;
    notes: string | null;
  };
  createdAt: string;
  updatedAt: string;
  relatedIds: string[];
  faq: Array<{
    question: string;
    answer: string;
    source: string | null;
  }> | null;
  seo: {
    title?: string;
    description?: string;
  } | null;
  sponsored?: {
    active: boolean;
    label?: string;
    sponsorName?: string;
    url?: string;
    disclosure?: string;
  };
  docsUrl: string;
  baseUrl: string | null;
  auth: {
    type: "api-key" | "oauth2" | "basic" | "other" | null;
    notes: string | null;
    source: string | null;
  };
  access: {
    model: "self-serve" | "application" | "partner-only" | null;
    applicationUrl: string | null;
    notes: string | null;
  };
  sandbox: {
    available: boolean | null;
    notes: string | null;
    source: string | null;
  };
  sdks: {
    language: string;
    url: string;
    official: boolean;
  }[];
  operations: Array<
    | "search"
    | "availability"
    | "pricing"
    | "booking"
    | "cancellation"
    | "content"
    | "reviews"
    | "routing"
    | "weather"
    | "entry-requirements"
    | "payments"
    | "other"
  >;
  dataCoverage: string | null;
  pricing: {
    model: "free" | "freemium" | "paid" | "commission" | "contact-sales" | null;
    notes: string | null;
    source: string | null;
  };
  rateLimits: {
    notes: string;
    source: string;
  } | null;
  commercialUse: {
    allowed: boolean | null;
    notes: string | null;
    source: string | null;
  };
  affiliate: {
    available: boolean | null;
    programUrl: string | null;
    source: string | null;
  };
  mcpIds: string[];
  openApiSpecUrl: string | null;
  integrationSpecs?: {
    protocol: "REST" | "GraphQL" | "SOAP/XML" | "NDC" | "gRPC" | "Other";
    responseFormat: "JSON" | "XML" | "JSON/XML" | "Other";
    versioning?: string | null;
    pagination?: string | null;
    webhooks?: boolean | null;
    idempotency?: boolean | null;
  };
  integrationFlow?: Array<{
    step: number;
    title: string;
    endpoint?: string | null;
    notes: string;
  }>;
  endpoints?: Array<{
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    path: string;
    summary: string;
    operation?:
      | "search"
      | "availability"
      | "pricing"
      | "booking"
      | "cancellation"
      | "content"
      | "reviews"
      | "routing"
      | "weather"
      | "entry-requirements"
      | "payments"
      | "other";
    authRequired?: boolean;
    keyParams?: string[];
    docsUrl?: string;
    source: string;
  }>;
  quickStart?: {
    headers?: {
      name: string;
      value: string;
      required: boolean;
    }[];
    examples: Array<{
      label: string;
      language: "bash" | "typescript" | "python" | "json" | "http";
      code: string;
      source: string;
    }>;
  };
  mock?: {
    tier: "contract-shaped" | "schema";
    providerId: string;
    baseUrl: string;
    providerVersion: string;
    supportsStatefulFlows: boolean;
    authMode:
      | "ean-sha512"
      | "hotelbeds-sha256"
      | "oauth2-client-credentials"
      | "api-key"
      | "bearer"
      | "none";
    demoKey?: string;
    demoSecret?: string;
    scenarios: string[];
  };
};

/** A published `provider` record (/catalog/v1/provider/<slug>.json). Unknown facts are null. */
export type ProviderRecord = {
  id: string;
  slug: string;
  type: "provider";
  name: string;
  summary: string;
  description: string | null;
  categories: string[];
  tags: string[];
  providerId: string | null;
  sources: Array<{
    url: string;
    label: string;
    kind:
      | "official-docs"
      | "repository"
      | "official-registry"
      | "announcement"
      | "pricing-page"
      | "terms"
      | "community"
      | "other";
    accessedAt: string;
  }>;
  repositoryUrl: string | null;
  license: string | null;
  status: "active" | "beta" | "deprecated" | "archived" | null;
  publication: "draft" | "published";
  verification: {
    status: "unverified" | "source-verified" | "tested";
    lastVerifiedAt: string | null;
    verifiedBy: string | null;
    evidence: Array<{
      kind: "pr" | "test-run" | "source-check";
      url: string;
      date: string;
    }>;
    notes: string | null;
  };
  createdAt: string;
  updatedAt: string;
  relatedIds: string[];
  faq: Array<{
    question: string;
    answer: string;
    source: string | null;
  }> | null;
  seo: {
    title?: string;
    description?: string;
  } | null;
  sponsored?: {
    active: boolean;
    label?: string;
    sponsorName?: string;
    url?: string;
    disclosure?: string;
  };
  officialWebsite: string;
  aliases: string[];
  kind:
    | "ota"
    | "metasearch"
    | "gds"
    | "airline"
    | "hotel-chain"
    | "aggregator"
    | "activities"
    | "mobility"
    | "data"
    | "payments"
    | "affiliate-network"
    | "other"
    | null;
  relationships: Array<{
    type: "parent" | "subsidiary" | "brand-of";
    providerId: string;
    source: string;
  }>;
  logo: {
    path: string;
    permissionSource: string;
  } | null;
};

/** A published `agent` record (/catalog/v1/agent/<slug>.json). Unknown facts are null. */
export type AgentRecord = {
  id: string;
  slug: string;
  type: "agent";
  name: string;
  summary: string;
  description: string | null;
  categories: string[];
  tags: string[];
  providerId: string | null;
  sources: Array<{
    url: string;
    label: string;
    kind:
      | "official-docs"
      | "repository"
      | "official-registry"
      | "announcement"
      | "pricing-page"
      | "terms"
      | "community"
      | "other";
    accessedAt: string;
  }>;
  repositoryUrl: string | null;
  license: string | null;
  status: "active" | "beta" | "deprecated" | "archived" | null;
  publication: "draft" | "published";
  verification: {
    status: "unverified" | "source-verified" | "tested";
    lastVerifiedAt: string | null;
    verifiedBy: string | null;
    evidence: Array<{
      kind: "pr" | "test-run" | "source-check";
      url: string;
      date: string;
    }>;
    notes: string | null;
  };
  createdAt: string;
  updatedAt: string;
  relatedIds: string[];
  faq: Array<{
    question: string;
    answer: string;
    source: string | null;
  }> | null;
  seo: {
    title?: string;
    description?: string;
  } | null;
  sponsored?: {
    active: boolean;
    label?: string;
    sponsorName?: string;
    url?: string;
    disclosure?: string;
  };
  origin: "first-party" | "third-party";
  version: string;
  path: string;
  runtime: {
    name: "node";
    version: string;
  };
  model: {
    provider: "anthropic";
    id: string;
  };
  dependencies: Array<{
    kind: "mcp" | "api" | "skill" | "tool";
    ref: string;
    required: boolean;
  }>;
  actions: Array<"search" | "plan" | "book" | "pay">;
  safety: {
    confirmationGate: string;
    confirmationTest: string;
    notes: string | null;
  };
  commands: {
    install: string | null;
    run: string;
    test: string;
  };
  env: {
    name: string;
    required: boolean;
    description: string;
  }[];
  examplePrompts: string[];
};

/** One category of the TravelKit taxonomy. */
export type Category = {
  id: string;
  label: string;
  definition: string;
  appliesTo: Array<"mcp" | "skill" | "api" | "agent">;
};
