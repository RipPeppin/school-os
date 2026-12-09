// Writes openapi.json from the contract: `pnpm openapi`.
import { writeFile } from "node:fs/promises";
import { OpenAPIGenerator } from "@orpc/openapi";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import { contract } from "../src/index.ts";

const generator = new OpenAPIGenerator({ schemaConverters: [new ZodToJsonSchemaConverter()] });
const spec = await generator.generate(contract, {
  info: { title: "school-os API", version: "0.0.0" },
});
const out = new URL("../openapi.json", import.meta.url);
await writeFile(out, `${JSON.stringify(spec, null, 2)}\n`);
console.log(`Wrote ${out.pathname}`);
