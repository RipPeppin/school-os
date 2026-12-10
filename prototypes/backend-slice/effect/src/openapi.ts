import { writeFileSync } from "node:fs"
import { OpenApi } from "effect/http-api"
import { Api } from "./api.ts"

writeFileSync(new URL("../openapi.json", import.meta.url), JSON.stringify(OpenApi.fromApi(Api), null, 2))
console.log("wrote openapi.json")
