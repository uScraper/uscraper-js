# uscraper — official JavaScript/TypeScript SDK

Official zero-dependency SDK for the [uScraper](https://uscraper.com) web data
platform: extraction, crawling, research and dataset operations with structured
errors and honest credit metering.


> **Module format**: this package is **ESM-only** (`import`/`export` — the modern TypeScript/JavaScript standard). CommonJS `require()` is not supported in this release. TypeScript type definitions provide compile-time guidance for request shapes; **server-side validation is authoritative** — unsupported extraction request shapes are rejected with a `422` validation response, never silently ignored.

## Install

```bash
npm install uscraper
```

## Create an API key

1. Create a free account at [uscraper.com/register](https://uscraper.com/register)
   — the free plan includes 1,000 recurring monthly credits, no card required.
2. Open the [developer portal](https://uscraper.com/portal) and choose **New key**.
3. Copy the key immediately; it is shown once and stored hashed. A key with
   extraction and read capability is sufficient for this SDK quick start.

## Quick start

```typescript
import { Uscraper } from 'uscraper';

// the API key is the first constructor argument
const client = new Uscraper(process.env.USCRAPER_API_KEY!);

// scrape(urls, options) — urls first, extraction options second
const result = await client.scrape(['https://example.com'], {
  extract: { presets: ['uscraper.preset.markdown'] },
  wait: 30, // seconds; 202 responses mean poll with client.getJob(id)
});

// iterate datasets with automatic cursor pagination
for await (const dataset of client.iterDatasets()) {
  console.log(dataset.id, dataset.name);
}
```

## Extraction presets and job states

Pass declarative presets directly under `extract.presets` — this is the wire
contract:

```typescript
await client.scrape('https://example.com', {
  extract: { presets: ['uscraper.preset.markdown'] },
});
```

There is no nested `extract.extraction` request field; the API rejects that
shape with a 422 validation error rather than silently ignoring it.

`waitForJob()` and `isTerminal()` treat `completed`, `partial`, `failed`,
`cancelled` and `timed_out` as terminal job states. A `timed_out` job hit its
wall-clock budget and will never resume; retrieve any partial dataset it
produced, or submit a narrower job.

## Error handling

```typescript
import { Uscraper, AuthenticationError, RateLimitError } from 'uscraper';

try {
  await client.scrape(['https://example.com'], { extract: { /* … */ } });
} catch (err) {
  if (err instanceof RateLimitError) {
    // inspect err.retryAfter / err.limit / err.remaining
  }
}
```

## Links

- Documentation: https://uscraper.com/developers
- OpenAPI specification: https://uscraper.com/openapi.yaml
- Website: https://uscraper.com
- Support: support@uscraper.com
- Issues: https://github.com/uscraper/uscraper-js/issues

## Licence

MIT — see [LICENSE](LICENSE). The SDK is open source; the hosted uScraper
platform is proprietary.
