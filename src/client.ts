/**
 * uScraper TypeScript client — fetch-based, zero runtime dependencies.
 * Requires Node 18+ (native fetch) or any modern runtime (Deno, Bun, edge).
 *
 * Retry contract: only idempotent GETs retry, only on transport failure or
 * 429/5xx, honoring Retry-After. POSTs are never blindly replayed because
 * extraction has real cost — idempotency keys are generated automatically.
 */
import { raiseForProblem, TimeoutError } from "./errors.js";
import type {
  Account, CaptureOptions, CaptureResult, CrawlOptions, Dataset, Export_, Job, MapOptions, Record_,
  SearchOptions, SearchResponse,
  ScrapeOptions, ScrapeResponse, Usage,
} from "./types.js";
import { isTerminal } from "./types.js";
import { randomUUID } from "crypto";

export interface ClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  userAgent?: string;
}

const DEFAULT_BASE_URL = "https://uscraper.com/api/v1";

export class Uscraper {
  private readonly base: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly ua: string;

  constructor(private readonly apiKey: string, opts: ClientOptions = {}) {
    if (!apiKey.startsWith("uc_")) {
      throw new Error("API keys have the form uc_<id>_<secret> — check the console's developer page");
    }
    this.base = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.maxRetries = opts.maxRetries ?? 3;
    this.ua = opts.userAgent ?? "uscraper-typescript/0.1";
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = this.base + path;
    let attempt = 0;
    for (;;) {
      attempt++;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const resp = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: "application/json",
            "User-Agent": this.ua,
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
        if (resp.ok) {
          return (await resp.json()) as T;
        }
        const retryAfterRaw = resp.headers.get("Retry-After");
        const retryAfter = retryAfterRaw !== null ? parseInt(retryAfterRaw, 10) : undefined;
        let payload: any = {};
        try {
          payload = await resp.json();
        } catch { /* non-json error body */ }
        if (method === "GET" && [429, 500, 502, 503, 504].includes(resp.status) && attempt <= this.maxRetries) {
          await sleep(Math.min((retryAfter ?? 2 ** attempt) * 1000, 30_000));
          continue;
        }
        raiseForProblem(resp.status, payload, retryAfter);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          throw new TimeoutError(`request timed out after ${this.timeoutMs}ms`);
        }
        if (method === "GET" && attempt <= this.maxRetries && !(err as any)?.status) {
          await sleep(Math.min(2 ** attempt * 1000, 30_000));
          continue;
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  /** Extract one or more URLs — most single pages complete inside this
   *  one call when wait > 0. Returns ScrapeResult with inline records, or
   *  a Job for polling when extraction outlives the wait window. */
  async scrape(urls: string | string[], opts: ScrapeOptions = {}): Promise<ScrapeResponse> {
    const list = typeof urls === "string" ? [urls] : urls;
    const resp = await this.request<any>("POST", "/scrape", {
      urls: list,
      extract: opts.extract,
      wait: opts.wait ?? 30,
      idempotency_key: opts.idempotencyKey ?? `sdk-${randomUUID()}`,
      budgets: opts.budgets,
    });
    return resp as ScrapeResponse;
  }

  /** Submit a bounded crawl — always async; poll with waitForJob. */
  async crawl(url: string, opts: CrawlOptions = {}): Promise<Job> {
    return this.request<Job>("POST", "/crawl", {
      url,
      max_pages: opts.maxPages ?? 25,
      max_depth: opts.maxDepth ?? 3,
      include_patterns: opts.includePatterns,
      exclude_patterns: opts.excludePatterns,
      extract: opts.extract,
      idempotency_key: opts.idempotencyKey ?? `sdk-${randomUUID()}`,
      budgets: opts.budgets,
    });
  }

  /** Discover a website's URL inventory — sitemaps and/or internal link
   * crawl. Always async. Billing follows real fetch work (bounded by
   * maxPages), never inventory size. */
  async map(url: string, opts: MapOptions = {}): Promise<Job> {
    return this.request<Job>("POST", "/map", {
      url,
      use_sitemaps: opts.useSitemaps ?? true,
      crawl_links: opts.crawlLinks ?? true,
      max_urls: opts.maxUrls ?? 1000,
      max_pages: opts.maxPages ?? 100,
      max_depth: opts.maxDepth ?? 2,
      probe_standard_paths: opts.probeStandardPaths ?? true,
      include_patterns: opts.includePatterns,
      exclude_patterns: opts.excludePatterns,
      idempotency_key: opts.idempotencyKey ?? `sdk-${randomUUID()}`,
      budgets: opts.budgets,
    });
  }

  /** Run a web search query — synchronous. The response carries the
   * provenance triple (provider, live, result_count); in production the
   * provider is Serper and results are live web search. */
  async search(query: string, opts: SearchOptions = {}): Promise<SearchResponse> {
    return this.request<SearchResponse>("POST", "/search", {
      query,
      count: opts.count ?? 10,
      offset: opts.offset ?? 0,
      language: opts.language,
      region: opts.region,
      type: opts.type,
      date_range: opts.dateRange,
      idempotency_key: opts.idempotencyKey ?? `sdk-${randomUUID()}`,
    });
  }

  /** News vertical — source attribution + provider-reported publication
   * info (absent when unreported, never fabricated). */
  async searchNews(query: string, opts: Omit<SearchOptions, 'type'> = {}): Promise<SearchResponse> {
    return this.search(query, { ...opts, type: 'news' });
  }

  /** Image vertical — metadata + attribution references only. uScraper
   * never downloads, rehosts or redistributes third-party image content. */
  async searchImages(query: string, opts: Omit<SearchOptions, 'type'> = {}): Promise<SearchResponse> {
    return this.search(query, { ...opts, type: 'images' });
  }

  // ── smart crawl (US7.2-COMPLETE §2) ──────────────────────────────

  /** Create a validated smart crawl plan from a natural-language objective.
   * One bounded AI planning call over deterministic discovery evidence.
   * NOTHING executes until confirmSmartCrawlPlan is called. */
  async createSmartCrawlPlan(objective: string, url: string, opts: { maxPages?: number } = {}): Promise<any> {
    return this.request("POST", "/smart-crawl/plans", { objective, url, max_pages: opts.maxPages });
  }

  async getSmartCrawlPlan(planUuid: string): Promise<any> {
    return this.request("GET", `/smart-crawl/plans/${planUuid}`);
  }

  /** Confirm — compiles the frozen validated scope into the standard crawl
   * machinery and reserves crawl credits. */
  async confirmSmartCrawlPlan(planUuid: string): Promise<any> {
    return this.request("POST", `/smart-crawl/plans/${planUuid}/confirm`, {});
  }

  async cancelSmartCrawlPlan(planUuid: string): Promise<any> {
    return this.request("POST", `/smart-crawl/plans/${planUuid}/cancel`, {});
  }

  // ── AI summaries (US7.2-COMPLETE §3) ─────────────────────────────

  /** Grounded AI summary — key points carry verbatim evidence quotes
   * verified against the source; dropped_ungrounded_points exposes what
   * failed verification. Optional, separately itemized. */
  async summarize(opts: {
    url?: string;
    jobId?: string;
    length?: 'short' | 'medium' | 'long';
    format?: 'paragraph' | 'bullets' | 'structured';
    language?: string;
    objective?: string;
  }): Promise<any> {
    return this.request("POST", "/summaries", {
      url: opts.url,
      job_id: opts.jobId,
      length: opts.length,
      format: opts.format,
      language: opts.language,
      objective: opts.objective,
    });
  }

  async getSummary(summaryUuid: string): Promise<any> {
    return this.request("GET", `/summaries/${summaryUuid}`);
  }

  // ── research synthesis (US7.2-COMPLETE §5) ───────────────────────

  /** AI-assisted synthesis — claims carry citations verified two ways:
   * source membership AND verbatim quote presence. Idempotent. */
  async synthesizeResearch(researchId: string): Promise<any> {
    return this.request("POST", `/research/${researchId}/synthesize`, {});
  }

  // ── research ────────────────────────────────────────────────

  /** Start a bounded multi-source research task. Deterministic mode
   * returns real evidence with source attribution — never invented
   * conclusions. Asynchronous: poll getResearch for completion. */
  async research(question: string, opts: { maxSources?: number; language?: string; region?: string; idempotencyKey?: string } = {}): Promise<any> {
    return this.request<any>("POST", "/research", {
      question,
      max_sources: opts.maxSources ?? 5,
      language: opts.language,
      region: opts.region,
      idempotency_key: opts.idempotencyKey ?? `sdk-${randomUUID()}`,
    });
  }

  async getResearch(id: string): Promise<any> {
    return this.request<any>("GET", `/research/${id}`);
  }

  async listResearch(): Promise<any> {
    return this.request<any>("GET", "/research");
  }

  async cancelResearch(id: string): Promise<any> {
    return this.request<any>("POST", `/research/${id}/cancel`, {});
  }

  // ── AI extraction ───────────────────────────────────────────

  /** Generate a validated declarative extraction plan from a natural-
   * language instruction. Review the plan, then confirm before execution. */
  async createAiExtractionPlan(instruction: string, urls: string[], opts: { desiredOutput?: object; reuse?: boolean } = {}): Promise<any> {
    return this.request<any>("POST", "/ai-extraction/plans", {
      instruction,
      urls,
      desired_output: opts.desiredOutput,
      reuse: opts.reuse ?? true,
    });
  }

  async getAiExtractionPlan(uuid: string): Promise<any> {
    return this.request<any>("GET", `/ai-extraction/plans/${uuid}`);
  }

  /** Confirm a validated plan — optionally with edits. Only confirmed
   * plans execute; this is the deliberate review step. */
  async confirmAiExtractionPlan(uuid: string, plan?: object): Promise<any> {
    return this.request<any>("POST", `/ai-extraction/plans/${uuid}/confirm`, plan ? { plan } : {});
  }

  /** Execute a confirmed plan. Runs stay on the confirmed plan's exact
   * host; cross-host URLs are rejected by design. */
  async runAiExtraction(planUuid: string, urls?: string[]): Promise<any> {
    return this.request<any>("POST", `/ai-extraction/plans/${planUuid}/runs`, urls ? { urls } : {});
  }

  async getAiExtractionRun(uuid: string): Promise<any> {
    return this.request<any>("GET", `/ai-extraction/runs/${uuid}`);
  }

  /** Convenience end-to-end helper: plan → confirm → run → wait. The
   * individual steps remain available when review-between-steps matters. */
  async extractWithAi(instruction: string, urls: string[], opts: { desiredOutput?: object; timeoutMs?: number; pollMs?: number } = {}): Promise<any> {
    const plan = await this.createAiExtractionPlan(instruction, urls, { desiredOutput: opts.desiredOutput });
    if (!plan?.uuid) throw new Error(`plan creation did not return a plan: ${JSON.stringify(plan)}`);
    if (!["validated", "confirmed"].includes(plan.status)) {
      throw new Error(`plan not valid: ${JSON.stringify(plan.validation_errors ?? plan.status)}`);
    }
    await this.confirmAiExtractionPlan(plan.uuid);
    const run = await this.runAiExtraction(plan.uuid);
    const deadline = Date.now() + (opts.timeoutMs ?? 300_000);
    while (Date.now() < deadline) {
      const status = await this.getAiExtractionRun(run.uuid);
      if (["completed", "partial", "failed", "cancelled", "timed_out"].includes(status.status)) return status;
      await new Promise((r) => setTimeout(r, opts.pollMs ?? 3_000));
    }
    throw new Error(`AI extraction run ${run.uuid} did not finish within timeout`);
  }

  async getJob(id: string): Promise<Job> {
    return this.request<Job>("GET", `/jobs/${id}`);
  }

  async cancelJob(id: string): Promise<Job> {
    return this.request<Job>("POST", `/jobs/${id}/cancel`, {});
  }

  async listJobs(opts: { limit?: number; status?: string; cursor?: string } = {}): Promise<{ data: Job[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (opts.limit) params.set("limit", String(opts.limit));
    if (opts.status) params.set("status", opts.status);
    if (opts.cursor) params.set("cursor", opts.cursor);
    const resp = await this.request<{ data: Job[]; next_cursor: string | null }>("GET", `/jobs?${params}`);
    return { data: resp.data, nextCursor: resp.next_cursor };
  }

  /** Poll until terminal state. The timeout is client-side and honest —
   *  it does not cancel the job; use cancelJob for that. */
  async waitForJob(id: string, opts: { timeoutMs?: number; pollMs?: number } = {}): Promise<Job> {
    const timeoutMs = opts.timeoutMs ?? 120_000;
    const pollMs = opts.pollMs ?? 2_000;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const job = await this.getJob(id);
      if (isTerminal(job)) return job;
      await sleep(pollMs);
    }
    throw new TimeoutError(`job ${id} not terminal after ${timeoutMs}ms`, undefined, "sdk_wait_timeout");
  }

  async listDatasets(opts: { limit?: number; cursor?: string } = {}): Promise<{ data: Dataset[]; nextCursor: string | null }> {
    const q = new URLSearchParams();
    if (opts.limit) q.set('limit', String(opts.limit));
    if (opts.cursor) q.set('cursor', opts.cursor);
    const resp = await this.request('GET', `/datasets?${q}`) as { data: Dataset[]; next_cursor?: string | null };
    return { data: resp.data, nextCursor: resp.next_cursor ?? null };
  }

  async *iterDatasets(): AsyncGenerator<Dataset> {
    let cursor: string | null = null;
    do {
      const page = await this.listDatasets({ cursor: cursor ?? undefined });
      yield* page.data;
      cursor = page.nextCursor;
    } while (cursor);
  }

  async getDataset(id: string): Promise<Dataset> {
    return this.request<Dataset>("GET", `/datasets/${id}`);
  }

  /** Memory-flat async iteration — pagination is the SDK's problem. */
  async *iterRecords(datasetId: string, pageSize = 100): AsyncGenerator<Record_> {
    let cursor: string | null = null;
    for (;;) {
      const params = new URLSearchParams({ limit: String(pageSize) });
      if (cursor) params.set("cursor", cursor);
      const resp = await this.request<{ data: Record_[]; next_cursor: string | null }>(
        "GET", `/datasets/${datasetId}/records?${params}`);
      for (const row of resp.data) yield row;
      cursor = resp.next_cursor;
      if (!cursor) return;
    }
  }

  /** Capture a rendered page — screenshots and/or PDF in one render pass.
   *  Credits are charged per artifact kind and only on success. */
  async capture(url: string, opts: CaptureOptions): Promise<CaptureResult> {
    const capture: Record<string, unknown> = {};
    if (opts.screenshot) capture.screenshot = opts.screenshot;
    if (opts.pdf) capture.pdf = opts.pdf;
    if (!opts.screenshot && !opts.pdf) {
      throw new Error("capture() needs at least one of screenshot/pdf");
    }
    const payload: Record<string, unknown> = { url, capture };
    if (opts.waitForSelector) payload.wait_for_selector = opts.waitForSelector;
    return this.request<CaptureResult>("POST", "/capture", payload);
  }

  /** Download one capture artifact as bytes. Artifacts are retention-bounded. */
  async downloadCapture(captureId: string): Promise<ArrayBuffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const resp = await fetch(`${this.base}/captures/${captureId}/download`, {
        headers: { Authorization: `Bearer ${this.apiKey}`, "User-Agent": this.ua },
        signal: controller.signal,
      });
      if (!resp.ok) {
        let payload: any = {};
        try { payload = await resp.json(); } catch { /* ignore */ }
        throw new Error(payload?.detail ?? payload?.title ?? `capture download failed (${resp.status})`);
      }
      return resp.arrayBuffer();
    } finally {
      clearTimeout(timer);
    }
  }

  async createExport(datasetId: string, format: "csv" | "json" = "csv"): Promise<Export_> {
    return this.request<Export_>("POST", `/datasets/${datasetId}/exports`, { format });
  }

  async downloadExport(exportId: string): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const resp = await fetch(`${this.base}/exports/${exportId}/download`, {
        headers: { Authorization: `Bearer ${this.apiKey}`, "User-Agent": this.ua },
        signal: controller.signal,
      });
      if (!resp.ok) {
        let payload: any = {};
        try { payload = await resp.json(); } catch { /* ignore */ }
        raiseForProblem(resp.status, payload);
      }
      return await resp.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async usage(): Promise<Usage> {
    return this.request<Usage>("GET", "/usage");
  }

  async account(): Promise<Account> {
    return this.request<Account>("GET", "/account");
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
