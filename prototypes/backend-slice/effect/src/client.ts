// Typed client derived from the shared HttpApi definition.
import { Effect } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Api } from "./api.ts"

export const makeClient = (baseUrl: string, token?: string) =>
  HttpApiClient.make(Api, {
    baseUrl,
    transformClient: (client) =>
      token ? client.pipe(HttpClient.mapRequest(HttpClientRequest.bearerToken(token))) : client
  }).pipe(Effect.provide(FetchHttpClient.layer))
