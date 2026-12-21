/** Browser capture quickstart — screenshots and PDFs through the isolated
 *  rendering pipeline.
 *
 *  from the SDK repository root: npm install && npm run build
 *  export USCRAPER_API_KEY=uc_...
 *  node examples/capture.mjs
 *
 *  Credits: screenshots cost 3 credits, PDFs 4 — charged only on success.
 *  Artifacts are retention-bounded; download promptly.
 */
import { writeFileSync } from "node:fs";
import { Uscraper } from "../dist/index.js";

const client = new Uscraper(process.env.USCRAPER_API_KEY);

// one render can yield several artifacts — page loads once, captures twice
const result = await client.capture("https://quotes.toscrape.com/", {
  screenshot: {
    full_page: true,
    format: "png",
    // viewport: { width: 390, height: 844 },   // mobile-shaped viewport
    // selector: ".quote",                      // element-only capture
  },
  pdf: { format: "A4", print_background: true },
});

console.log(`${result.final_url} — ${result.credits_charged} credits, ${result.elapsed_ms}ms`);
for (const artifact of result.artifacts) {
  const data = await client.downloadCapture(artifact.id);
  const filename = `capture.${artifact.format}`;
  writeFileSync(filename, Buffer.from(data));
  console.log(`  ${artifact.kind}: ${data.byteLength} bytes → ${filename}`);
}
