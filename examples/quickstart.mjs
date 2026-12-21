/** Quickstart — first extraction in five lines.
 *
 *  from the SDK repository root: npm install && npm run build
 *  export USCRAPER_API_KEY=uc_...
 *  node examples/quickstart.mjs
 */
import { Uscraper, isScrapeResult, RateLimitError } from "../dist/index.js";

const client = new Uscraper(process.env.USCRAPER_API_KEY);

try {
  const result = await client.scrape("https://example.com/", {
    extract: { metadata: true, links: true },
  });

  if (isScrapeResult(result)) {
    for (const record of result.records) {
      console.log(record.url, "->", record.data?.metadata?.title ?? "(no title)");
    }
  } else {
    const job = await client.waitForJob(result.id);
    console.log("job finished:", job.status, `(${job.pages_succeeded} pages)`);
  }

  const usage = await client.usage();
  console.log(`credits remaining: ${usage.credits_balance}`);
} catch (e) {
  if (e instanceof RateLimitError) {
    console.error(`rate limited — retry after ${e.retryAfter}s`);
  } else {
    throw e;
  }
}
