# uscraper — official JavaScript/TypeScript SDK

Official zero-dependency SDK for the [uScraper](https://uscraper.com) web data
platform: extraction, crawling, research and dataset operations with structured
errors and honest credit metering.

## Install

```bash
npm install uscraper
```

Until registry publication completes, install from the GitHub release artifact
(see [releases](https://github.com/uscraper/uscraper-js/releases)).

## Quick start

```typescript
import { UscraperClient } from 'uscraper';

const client = new UscraperClient({ apiKey: process.env.USCRAPER_API_KEY! });

const result = await client.scrape({
  urls: ['https://example.com'],
  extract: { extraction: { presets: ['uscraper.preset.markdown'] } },
});
```

Get an API key at [uscraper.com](https://uscraper.com/register) — the free plan
includes 1,000 recurring monthly credits, no card required.

## Documentation

Full API reference: https://uscraper.com/developers

## Licence

MIT — see [LICENSE](LICENSE). The SDK is open source; the hosted uScraper
platform is proprietary.
