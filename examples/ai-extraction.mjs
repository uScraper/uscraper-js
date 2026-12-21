/** AI extraction quickstart — natural-language structured data.
 *
 *   from the SDK repository root: npm install && npm run build
 *   export USCRAPER_API_KEY=uc_...
 *   node examples/ai-extraction.mjs
 */
import { Uscraper } from "../dist/index.js";

const client = new Uscraper(process.env.USCRAPER_API_KEY);

const plan = await client.createAiExtractionPlan(
  "Extract all products with names, prices and availability — one row per product",
  ["https://example-shop.test/catalogue"],
);
console.log("plan:", plan.status, "—", plan.plan?.record_structure);

if (plan.status !== "validated") {
  console.error("plan needs review:", plan.validation_errors);
  process.exit(1);
}

await client.confirmAiExtractionPlan(plan.uuid);
const run = await client.runAiExtraction(plan.uuid);

const deadline = Date.now() + 300_000;
let status;
while (Date.now() < deadline) {
  status = await client.getAiExtractionRun(run.uuid);
  if (["completed", "partial", "failed", "cancelled", "timed_out"].includes(status.status)) break;
  await new Promise((r) => setTimeout(r, 3000));
}

console.log("finished:", status?.status);
console.log("routing — semantic calls:", status?.semantic_calls,
  "deterministic hits:", status?.deterministic_field_hits);
if (status?.dataset_uuid) {
  console.log("dataset:", status.dataset_uuid);
}
