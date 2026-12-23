# Changelog

## 0.2.2

### Corrected

- `Job.status` now includes the production terminal state `timed_out`.
  `isTerminal()` and `waitForJob()` recognize it, so a wall-clock-timeout job
  resolves honestly instead of polling until the SDK-side wait timeout.
- AI-extraction convenience polling also treats `timed_out` as terminal.
- `ScrapeOptions.extract` exposes the production wire fields `presets` and
  `advanced`. Presets are passed directly as `extract.presets` — for example
  `extract: { presets: ['uscraper.preset.markdown'] }`.
- README/examples now use the correct `getJob()` method and build output
  paths, and document the terminal-state contract.
- Added mock-transport contract tests proving scrape and crawl serialize
  presets flat under `extract` and never emit nested `extract.extraction`.
- Package metadata now uses the official brand identity — author/maintainer
  `uScraper <support@uscraper.com>`, homepage `https://uscraper.com`, and
  accurate discovery keywords. README onboarding links install, API-key
  creation in the developer portal, first extraction, and documentation.

### Compatibility

This is a corrective, backward-compatible release for every integration that
was functioning against the real API. The nested `extract.extraction` shape
was never a server wire field: it was silently meaningless before and is now
explicitly rejected by the server with 422, so no working integration could
have depended on it. Adding `timed_out` expands a status union and client-side
terminal detection; it does not remove or alter any prior state. Exposing
preset types is additive.

## 0.2.1

- Corrected npm package metadata and package contents.
- Corrected quick-start constructor and method signatures.
- Added the TypeScript test compilation layout used by the repository test
  workflow.

## 0.2.0

Initial public release.

- Authenticated extraction, crawling, research and dataset operations
- Dataset listing with cursor pagination
- Structured error taxonomy with rate-limit handling
- Zero runtime dependencies
