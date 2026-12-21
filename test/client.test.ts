/** SDK contract tests against a node:http mock — deterministic, no network. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "http";
import { Uscraper } from "../src/index.js";
import { RateLimitError, AuthenticationError, InsufficientCreditsError, UnsupportedCapabilityError, isScrapeResult, isTerminal } from "../src/index.js";

type Handler = (body: any) => [number, any, Record<string, string>?];
let routes: Record<string, Handler> = {};
let hits: { method: string; path: string; auth: string | undefined }[] = [];
let server: Server;
let baseUrl: string;

before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      hits.push({ method: req.method!, path: req.url!, auth: req.headers.authorization });
      const key = `${req.method} ${req.url!.split("?")[0].replace(/^\/api\/v1/, "")}`;
      const handler = routes[key] ?? routes[`${req.method} *`];
      if (!handler) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ code: "not_found", title: "nf", status: 404 }));
        return;
      }
      const [status, payload, headers] = handler(body ? JSON.parse(body) : undefined);
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(payload));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address() as any;
  baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
});

after(() => server.close());

function client() {
  return new Uscraper("uc_test_" + "a".repeat(64), { baseUrl, timeoutMs: 5000, maxRetries: 1 });
}

test("auth header shape", async () => {
  routes["GET /account"] = () => [200, { workspace: {}, plan: {}, limits: {}, capabilities: {} }];
  hits = [];
  await client().account();
  assert.ok(hits[0].auth?.startsWith("Bearer uc_test_"));
});

test("rate limit typed error carries retry-after", async () => {
  routes["GET /account"] = () => [429, { code: "rate_limited", title: "Rate limit exceeded", status: 429 }, { "retry-after": "7" }];
  // maxRetries exhausted -> raises with the hint
  await assert.rejects(client().account(), (e: any) => {
    assert.ok(e instanceof RateLimitError);
    assert.equal(e.code, "rate_limited");
    assert.equal(e.retryAfter, 7);
    return true;
  });
});

test("401 typed as AuthenticationError", async () => {
  routes["GET /account"] = () => [401, { code: "unauthorized", title: "Invalid API key", status: 401 }];
  await assert.rejects(client().account(), AuthenticationError);
});

test("402 typed as InsufficientCreditsError", async () => {
  routes["POST /scrape"] = () => [402, { code: "insufficient_credits", title: "Insufficient credits", status: 402 }];
  await assert.rejects(client().scrape("https://example.com/", { wait: 0 }), InsufficientCreditsError);
});

test("reserved seam surfaces UnsupportedCapabilityError", async () => {
  routes["POST /scrape"] = () => [422, { code: "unsupported_capability", title: "Unsupported capability", status: 422 }];
  await assert.rejects(
    client().scrape("https://example.com/", { extract: { schema: {} as any } as any, wait: 0 }),
    UnsupportedCapabilityError,
  );
});

test("sync scrape result type guard", async () => {
  routes["POST /scrape"] = (body) => {
    assert.ok(body.idempotency_key.startsWith("sdk-"));
    return [200, {
      job: { id: "j1", type: "scrape_urls", status: "completed", pages_succeeded: 1, pages_failed: 0, credits_charged: 1 },
      records: [{ url: "https://example.com/", data: { title: "Example" } }],
    }];
  };
  const result = await client().scrape("https://example.com/");
  assert.ok(isScrapeResult(result));
  if (isScrapeResult(result)) {
    assert.equal(result.records[0].data.title, "Example");
  }
});

test("iterRecords drains pagination", async () => {
  routes["GET /datasets/ds1/records"] = () => [200, { data: [{ url: "u1", data: {} }], next_cursor: null }];
  const rows = [];
  for await (const r of client().iterRecords("ds1")) rows.push(r);
  assert.equal(rows.length, 1);
});

test("waitForJob resolves terminal", async () => {
  let calls = 0;
  routes["GET /jobs/j1"] = () => {
    calls++;
    return [200, { id: "j1", type: "scrape_urls", status: calls < 2 ? "running" : "completed" }];
  };
  const job = await client().waitForJob("j1", { timeoutMs: 5000, pollMs: 20 });
  assert.equal(job.status, "completed");
});

test("waitForJob treats timed_out as terminal", async () => {
  routes["GET /jobs/j-timeout"] = () => [
    200,
    { id: "j-timeout", type: "scrape_urls", status: "timed_out", pages_succeeded: 0, pages_failed: 1, credits_charged: 0 },
  ];
  const job = await client().waitForJob("j-timeout", { timeoutMs: 1000, pollMs: 10 });
  assert.equal(job.status, "timed_out");
  assert.ok(isTerminal(job));
});

test("scrape serializes presets flat under extract — never nested extraction", async () => {
  routes["POST /scrape"] = (body) => {
    assert.deepEqual(body.extract, { presets: ["uscraper.preset.markdown"] });
    assert.equal(Object.hasOwn(body.extract, "extraction"), false);
    return [202, { id: "j1", type: "scrape_urls", status: "queued", pages_succeeded: 0, pages_failed: 0, credits_charged: 0 }];
  };
  const result = await client().scrape("https://example.com/", {
    extract: { presets: ["uscraper.preset.markdown"] },
    wait: 0,
  });
  assert.equal((result as any).status, "queued");
});

test("crawl serializes presets flat under extract — never nested extraction", async () => {
  routes["POST /crawl"] = (body) => {
    assert.deepEqual(body.extract, { presets: ["uscraper.preset.markdown"] });
    assert.equal(Object.hasOwn(body.extract, "extraction"), false);
    return [202, { id: "j-crawl", type: "crawl_site", status: "queued", pages_succeeded: 0, pages_failed: 0, credits_charged: 0 }];
  };
  const job = await client().crawl("https://example.com/", {
    extract: { presets: ["uscraper.preset.markdown"] },
  });
  assert.equal(job.status, "queued");
});

test("extractWithAi stops polling on timed_out", async () => {
  routes["POST /ai-extraction/plans"] = () => [200, { uuid: "p1", status: "validated", plan: { fields: [] } }];
  routes["POST /ai-extraction/plans/p1/confirm"] = () => [200, { uuid: "p1", status: "confirmed" }];
  routes["POST /ai-extraction/plans/p1/runs"] = () => [202, { uuid: "r1", status: "queued" }];
  routes["GET /ai-extraction/runs/r1"] = () => [200, { uuid: "r1", status: "timed_out" }];

  const run = await client().extractWithAi("extract titles", ["https://example.com/"], { timeoutMs: 1000, pollMs: 5 });
  assert.equal(run.status, "timed_out");
});
