# uscraper — official JavaScript/TypeScript SDK

Official zero-dependency SDK for the [uScraper](https://uscraper.com) web data
platform: extraction, crawling, research and dataset operations with structured
errors and honest credit metering.

## Install

```bash
npm install uscraper
```

## Quick start

```typescript
import { Uscraper } from 'uscraper';

// the API key is the first constructor argument
const client = new Uscraper(process.env.USCRAPER_API_KEY!);

// scrape(urls, options) — urls first, extraction options second
const result = await client.scrape(['https://example.com'], {
  extract: { extraction: { presets: ['uscraper.preset.markdown'] } },
  wait: 30, // seconds; 202 responses mean poll with client.job(id)
});

// iterate datasets with automatic cursor pagination
for await (const dataset of client.listDatasets()) {
  console.log(dataset.id, dataset.name);
}
```

Get an API key at [uscraper.com](https://uscraper.com/register) — the free plan
includes 1,000 recurring monthly credits, no card required.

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
- Issues: https://github.com/uscraper/uscraper-js/issues

## Licence

MIT — see [LICENSE](LICENSE). The SDK is open source; the hosted uScraper
platform is proprietary.
