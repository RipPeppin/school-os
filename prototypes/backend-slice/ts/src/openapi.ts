import { OpenAPIGenerator } from "@orpc/openapi";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import { writeFileSync } from "node:fs";
import { router } from "./router.js";

const spec = await new OpenAPIGenerator({ schemaConverters: [new ZodToJsonSchemaConverter()] })
  .generate(router, { info: { title: "school-os backend slice", version: "0.0.0" }, servers: [{ url: "/v1" }] });
writeFileSync("openapi.json", JSON.stringify(spec, null, 2));
console.log("wrote openapi.json:", Object.keys(spec.paths ?? {}).join(", "));
process.exit(0);
