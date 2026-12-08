# Screens talk only to the API contract

Screens reach the server only through a typed oRPC contract that also publishes OpenAPI, and only through each module's own data hooks (such as `useRoster()`), never by calling the transport directly. Generated fake data answers the contract during development. This lets us build the screens before choosing the backend (#6), and lets any server that passes the contract tests replace another, including Laravel Go once it reaches 1.0.

## Consequences

- The same seam rule applies on the server: school logic is plain TypeScript, and only one adapter each touches the web framework, the database, jobs, messaging, file storage and sign-in.
- Contract tests run against both the fake data and the real server.
