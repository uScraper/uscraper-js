/** Shapes mirroring openapi.yaml — frozen-additive, unknown fields ignored. */

export interface JobError {
  category: string;
  message: string;
}

/** Extraction job lifecycle states. `timed_out` is a real terminal state:
 *  the job hit its wall-clock budget and will never resume. */
export type JobStatus = "queued" | "running" | "completed" | "partial" | "failed" | "cancelled" | "timed_out";

export interface Job {
  id: string;
  type: "scrape_urls" | "crawl_site" | "map_site";
  status: JobStatus;
  created_at?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  pages_succeeded: number;
  pages_failed: number;
  credits_charged: number;
  error?: JobError | null;
  dataset_id?: string | null;
}

export interface Record_ {
  url: string;
  extracted_at?: string | null;
  data: Record<string, unknown>;
}

export interface ScrapeResult {
  job: Job;
  records: Record_[];
}

export interface Dataset {
  id: string;
  job_id?: string | null;
  record_count: number;
  created_at?: string | null;
  name?: string | null;
}

export interface Export_ {
  id: string;
  dataset_id?: string | null;
  format: "csv" | "json";
  status: "generating" | "ready" | "failed" | "expired";
  byte_size?: number | null;
  expires_at?: string | null;
  created_at?: string | null;
}

export interface Usage {
  credits_balance: number;
  period: {
    started_at: string;
    ends_at: string;
    credits_used: number;
    jobs_submitted: number;
    pages_extracted: number;
  };
}

export interface Account {
  workspace: { id: string; name: string };
  plan: { key: string; name: string };
  limits: {
    monthly_credits: number;
    concurrent_jobs: number;
    max_pages_per_job: number;
    rate_limit_per_minute: number;
    dataset_retention_days: number;
  };
  capabilities: Record<string, boolean>;
}

export interface ScrapeOptions {
  extract?: {
    metadata?: boolean;
    links?: boolean;
    emails?: boolean;
    phones?: boolean;
    fields?: { name: string; type: "css" | "css_attr" | "meta" | "regex"; selector: string; attribute?: string }[];
    /** declarative extraction presets, e.g. "uscraper.preset.markdown" — passed
     *  directly under extract (never nested in an "extraction" key) */
    presets?: string[];
    advanced?: Record<string, unknown>;
  };
  wait?: number;
  idempotencyKey?: string;
  budgets?: Partial<{
    max_wall_clock_seconds: number;
    request_timeout_ms: number;
    max_response_bytes: number;
    max_concurrency: number;
  }>;
}

export interface CrawlOptions extends Omit<ScrapeOptions, "wait"> {
  maxPages?: number;
  maxDepth?: number;
  includePatterns?: string[];
  excludePatterns?: string[];
}

export interface MapOptions {
  useSitemaps?: boolean;
  crawlLinks?: boolean;
  /** inventory cap — rows are never the billing unit */
  maxUrls?: number;
  /** fetch budget — the billing ceiling for the whole discovery */
  maxPages?: number;
  maxDepth?: number;
  probeStandardPaths?: boolean;
  includePatterns?: string[];
  excludePatterns?: string[];
  idempotencyKey?: string;
  budgets?: Record<string, unknown>;
}

export type ScrapeResponse = ScrapeResult | Job;

export function isScrapeResult(r: ScrapeResponse): r is ScrapeResult {
  return "records" in r;
}

const TERMINAL_JOB_STATUSES: readonly JobStatus[] = ["completed", "partial", "failed", "cancelled", "timed_out"];

export function isTerminal(job: Job): boolean {
  return TERMINAL_JOB_STATUSES.includes(job.status);
}

/** Browser capture options (US6-D) — mirrors the capture contract exactly. */
export interface CaptureOptions {
  screenshot?: {
    full_page?: boolean;
    format?: "png" | "jpeg" | "webp";
    quality?: number;
    viewport?: { width: number; height: number };
    /** capture only this element */
    selector?: string;
  };
  pdf?: {
    format?: "A3" | "A4" | "A5" | "Letter" | "Legal";
    print_background?: boolean;
  };
  /** wait for a selector before capture (bounded) */
  waitForSelector?: string;
}

export interface CaptureArtifact {
  id: string;
  kind: string;
  format: string;
  bytes: number;
  download_url?: string;
  expires_at?: string;
}

export interface CaptureResult {
  final_url: string;
  status: number;
  title?: string;
  elapsed_ms: number;
  credits_charged: number;
  artifacts: CaptureArtifact[];
}

export interface SearchOptions {
  count?: number;
  offset?: number;
  language?: string;
  region?: string;
  /** web | news | images — news/images are independently gated verticals */
  type?: 'web' | 'news' | 'images';
  /** news-only time filter: day | week | month | year */
  dateRange?: 'day' | 'week' | 'month' | 'year';
  idempotencyKey?: string;
}

export interface SearchResultItem {
  title: string;
  url: string;
  /** news: provider-reported publication info — absent when unreported, never fabricated */
  published_at?: string;
  /** news: source attribution */
  source?: string;
  /** images: references + dimensions — metadata only, never rehosted content */
  image_url?: string;
  thumbnail_url?: string;
  width?: number;
  height?: number;
  source_domain?: string;
  snippet: string;
  position: number;
}

export interface SearchResponse {
  id: string;
  query: string;
  status: string;
  /** provenance triple — mock providers always report live: false */
  provider: string;
  live: boolean;
  result_count: number;
  elapsed_ms: number;
  results: SearchResultItem[];
  credits_charged: number;
}
