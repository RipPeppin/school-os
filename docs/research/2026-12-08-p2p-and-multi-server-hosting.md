# Peer-to-peer and multi-server hosting for the school platform

Research date: 2026-12-08. Question: can the planned LMS + SIS be "hosted on multiple servers" with peer-to-peer tech (iroh or Pears/Holepunch), and what should it use instead or alongside?

Facts below come from each project's own docs, repos or package registry, checked on the research date. Sections marked **Analysis** are interpretation, not sourced fact. Anything about what privacy law requires is research, not legal advice; an attorney should confirm. The privacy background is in [2026-11-30-florida-student-privacy.md](2026-11-30-florida-student-privacy.md).

## Not verified

- Named iroh production users beyond the logos on n0's homepage, and how those apps use iroh.
- Whether Keet's own app source is open; only the Pear stack's repos were checked.
- Blind peer behavior in detail (encryption at rest, deletion on request); only the READMEs' one-line descriptions were read.
- iroh-docs revocation or deletion semantics beyond the write-access keypair; the docs page does not cover removing a writer.
- PowerSync Open Edition feature limits versus Enterprise.
- Zero and Electric behavior under long offline periods; not tested.
- Managed Postgres options and prices per provider.
- How Florida s. 1002.42 retention or correction rules apply to a private school's digital records; see the privacy research file and confirm with counsel.

## Bottom line (analysis)

- **Skip P2P in the v1 core.** Student records need one authority that can revoke access, correct a record, delete it everywhere and keep an audit log. Both P2P stacks are built on signed, replicated logs held by every peer. That is the opposite of what a gradebook needs.
- **Build v1 as a normal server app on one Postgres database**, with streaming replication or managed Postgres for a second server, and off-site backups. This covers both a small self-hosting school and a multi-tenant host.
- **Design for a server-authoritative sync engine from day one, not CRDT P2P.** Zero or PowerSync (both Apache-2.0, both sync from Postgres, both check permissions on the server) fit "fast UI, works through weak Wi-Fi" without giving up server authority. Pick one at the start of the frontend data layer; do not add it later.
- **P2P is a possible later, optional module** for large files (lesson videos to classroom devices over the LAN) or for linking a school's on-site box to its cloud copy through NAT. iroh is the better candidate for that because it is a transport, not a data model.

## 1. iroh

What it is:

- An open-source P2P networking stack: you dial a peer by public key, it tries a direct QUIC connection with hole punching, and falls back to relay servers when that fails. https://github.com/n0-computer/iroh
- Relays forward end-to-end encrypted traffic, cannot read it, and are stateless; n0 says about 9 in 10 network conditions allow a direct connection. https://docs.iroh.computer/concepts/relays
- n0 runs free public relays that are rate-limited, shared, and carry no uptime guarantee. Paid managed relays exist, and the relay software is free to self-host. https://docs.iroh.computer/concepts/relays , https://www.iroh.computer/
- Written in Rust. License: MIT or Apache-2.0. https://github.com/n0-computer/iroh

Protocols on top:

- **iroh-blobs**: content-addressed (BLAKE3) file transfer. Latest release v0.104.1, 4 Nov 2026, so still pre-1.0. https://docs.iroh.computer/protocols/blobs , https://github.com/n0-computer/iroh-blobs/releases
- **iroh-gossip**: pub/sub over a swarm. v0.102.0 (3 Nov 2026) is the last release on the current wire protocol; 1.0 will break the wire protocol and 0.102 and 1.0 nodes will not talk to each other. https://www.iroh.computer/blog/iroh-gossip-road-to-1-0
- **iroh-docs**: a CRDT key-value store that syncs by set reconciliation, using blobs for content and gossip for live updates. A document's identity is the public key of a keypair that gates write access, and a ticket can grant write access to peers. Latest release v0.100.0, 27 May 2026. https://docs.iroh.computer/protocols/kv-crdts , https://github.com/n0-computer/iroh-docs/releases

Maturity:

- iroh 1.0.0 shipped 15 Jun 2026 ("Dial keys, not IPs"); the latest is v1.6.0, 2 Dec 2026. https://github.com/n0-computer/iroh/releases/tag/v1.0.0 , https://github.com/n0-computer/iroh/releases
- Release policy: majors at least 6 months apart, the next major's wire protocol must stay compatible with the previous major, and patches only go to the latest minor. Longer support is a paid tier. https://docs.iroh.computer/about/release-policy
- Only the core `iroh` crate is 1.0. Blobs, gossip and docs are not.

TypeScript:

- JavaScript bindings are `@number0/iroh` on npm, Node.js 20.3+ only, built with napi-rs from iroh-ffi with prebuilt native binaries (no Intel macOS build). https://docs.iroh.computer/languages/javascript
- The npm package is at 1.2.0 while core iroh is at 1.6.0, so the bindings lag. https://www.npmjs.com/package/@number0/iroh , https://github.com/n0-computer/iroh/releases
- Browsers: iroh compiles to WebAssembly, but in a browser it runs in "relay only" mode with no hole punching. https://www.iroh.computer/blog/iroh-0-32-0-browser-alpha-qad-and-n0-future
- Bindings also exist for Swift, Kotlin, Python, Go and C. https://www.iroh.computer/

Production users:

- n0 says iroh "powers apps for hundreds of thousands of devices", and its homepage shows logos including nous, rave, paycode and strada. Not independently verified. https://www.iroh.computer/

## 2. Pears / Holepunch

What it is:

- **Pear**: a platform to build, distribute and update P2P apps: a CLI to stage and seed releases, plus Pear OTA (`pear-runtime`) for in-app updates. https://docs.pears.com/
- **Bare**: a small, modular JavaScript runtime for desktop and mobile; Pear and the P2P modules run on it, and the P2P modules also run on Node.js. https://github.com/holepunchto/bare , https://docs.pears.com/
- **Hypercore**: a secure, distributed append-only log with signed Merkle trees and sparse replication. Supports block encryption (`encryption: { key }`). https://github.com/holepunchto/hypercore
- **Hyperbee**: an append-only B-tree on a Hypercore (sorted key-value). https://github.com/holepunchto/hyperbee
- **Hyperdrive**: a distributed file system on Hypercores. https://github.com/holepunchto/hyperdrive
- **Hyperswarm**: finds and connects peers interested in a "topic" over a DHT (HyperDHT) with Noise keypairs; an optional `firewall` callback rejects peers by public key. https://github.com/holepunchto/hyperswarm
- **Autobase**: multi-writer. Each writer appends to its own core; nodes form a causal DAG and are linearized into an eventually consistent order, then an `apply` function builds a view (event sourcing). New causal information can reorder nodes and the view is undone and re-applied. Ordering becomes final at checkpoints signed by a quorum of indexers, which only advance while a majority of indexers keep writing. https://github.com/holepunchto/autobase
- **Blind peers**: servers that keep hypercores and autobases available for others (always-on mirrors). https://github.com/holepunchto/blind-peering , https://github.com/holepunchto/blind-peer

Language, license, maturity:

- JavaScript throughout. Hypercore, Hyperbee and Hyperswarm are MIT; Autobase, Bare, Pear and Hyperdrive are Apache-2.0 (GitHub license metadata and npm). https://github.com/holepunchto/hypercore , https://github.com/holepunchto/autobase
- Versions on 2026-12-08: hypercore 11.41.2, autobase 7.28.2, hyperswarm 4.17.2, bare 1.40.0, pear-runtime 1.4.0 (npm registry). https://www.npmjs.com/package/autobase
- Hypercore 10 is described as LTS with a forward-compatible storage format and wire protocol. https://github.com/holepunchto/hypercore

Production apps:

- Keet, an end-to-end encrypted P2P chat and video app, is built by Holepunch on the Pear stack. Holepunch is backed by Tether. https://keet.io/
- pears.com also lists QVAC, Holesail, Where Fam and rewindbitcoin. https://pears.com/

Access control and deletion:

- Write access in Autobase is a writer list changed by `addWriter` / `removeWriter`, applied inside the replicated log itself. https://github.com/holepunchto/autobase
- Read access is "anyone who has the key (and the encryption key) and finds a peer". There is no server that can refuse a read. **Analysis**, based on the Hypercore and Hyperswarm READMEs above.
- Deletion is local only: `core.clear()` frees blocks "from your local cache", and Hyperdrive's clear "deletes the blob from storage to free up space, but the file structure reference is kept". `truncate()` shortens a log but bumps a fork id that other peers must accept. Nothing forces other peers to delete their copies. https://github.com/holepunchto/hypercore , https://github.com/holepunchto/hyperdrive

## 3. Fit for student records (analysis)

| Need | Central server + Postgres | P2P logs (Hypercore/Autobase, iroh-docs) |
| --- | --- | --- |
| Revoke a user | Disable the account; next request fails | Remove the writer, rotate keys; past data already copied to their device stays there |
| Correct a record | Update the row; everyone sees the new value | Append a correction; the old value stays in the signed history on every peer |
| Delete data (on request, at retention end, after a breach) | Delete rows and backups you control | Cannot force other peers to delete; append-only by design |
| Audit log | Server writes it; users cannot skip it | Each peer has the log, but reads leave no trace |
| Admin authority | The school's admin role | Whoever holds keys; needs a quorum of indexers online to finalize order |
| Gradebook consistency | Transactions; one value at a time | Eventually consistent; order can change until a checkpoint |
| Backups | pg_dump / WAL archive, standard tools | Every peer is a copy, which is also the privacy problem |
| Multi-tenant hosting | Schema or row per school; standard | Every school's data spread across devices you do not run |

Where P2P could really help:

- **Big files on weak Wi-Fi**: lesson videos or textbook scans pulled once to a classroom device and shared over the LAN (iroh-blobs, Hyperdrive). Content is not student data, so the deletion problem does not arise.
- **Linking an on-site box to the cloud through NAT** without opening ports: iroh's dial-by-key with relays. Tailscale already does this for the owner today, so this is a nice-to-have.
- **Backups between the school's own two servers**: works, but restic/pgBackRest/Litestream do it with less novelty.

Where it is a poor fit: grades, attendance, report cards, discipline, health, admissions and billing; anything a parent can ask to see or correct; anything with retention or deletion rules.

## 4. Conventional ways to run on more than one server

Postgres:

- Streaming replication ships WAL to a standby; log shipping is asynchronous, so a crash can lose the last unshipped transactions unless synchronous replication is used. https://www.postgresql.org/docs/current/warm-standby.html
- Postgres does not detect failure or promote the standby by itself; you need external tooling, and a STONITH-style way to stop the old primary. Promotion is `pg_ctl promote`. https://www.postgresql.org/docs/current/warm-standby-failover.html
- Managed Postgres (any provider) hides this. Not researched per provider here.

SQLite:

- **Litestream** continuously copies SQLite WAL pages to object storage (S3 and compatible, Azure, B2 and others) as LTX files; it is a backup and restore tool with VFS read replicas, not automatic failover. Apache-2.0, v0.5.19 on 2 Dec 2026. https://litestream.io/how-it-works/ , https://github.com/benbjohnson/litestream
- **LiteFS** replicates SQLite across machines through a FUSE file system; its README says "actively maintained but currently in a beta state". Last release v0.5.14, 22 Apr 2025. https://github.com/superfly/litefs
- **Turso embedded replicas**: reads from a local file, writes go to the cloud primary unless `offline` is set; "fully supported in production", though Turso now recommends Turso Sync for new projects. https://docs.turso.tech/features/embedded-replicas/introduction

Sync engines (local-first or local-cache):

| Engine | Model | Auth | License, version |
| --- | --- | --- | --- |
| Zero (Rocicorp) | Syncs query results from Postgres into a local client store; reads and writes hit local first. Needs Postgres `wal_level=logical`. | Mutators run on the server as plain TypeScript; read permissions filter by server-side auth context. | Apache-2.0, `@rocicorp/zero` 1.12.0 |
| PowerSync | Syncs Postgres (and others) into client SQLite; self-hostable Open Edition, paid Enterprise Self-Hosted. | Sync Streams decide what each user receives; writes go through your backend. | Apache-2.0 service, `@powersync/web` 2.7.1 |
| ElectricSQL | Syncs Postgres "shapes" over HTTP; now markets itself as an agent platform built on sync. | Put a proxy or gatekeeper in front of `GET /v1/shape`. | Apache-2.0, `@electric-sql/client` 1.5.28 |
| LiveStore | Event-sourced reactive SQLite in the client with pluggable sync backends. | Your sync backend. | Apache-2.0, 0.5.1 (pre-1.0) |
| Jazz | Relational database that runs inside your backend, with permissions defined in TypeScript. | Built-in permission policies. | MIT, 2.0.0-beta.8 |
| Automerge | CRDT library; peers merge offline edits. | None built in. | MIT, 3.5.0 |
| Yjs | CRDT shared types for collaborative editing. | None built in. | MIT, 13.6.33 |

Sources: Zero https://zero.rocicorp.dev/docs/introduction and Context7 `/rocicorp/zero-docs` (pages `connecting-to-postgres`, `mutators`, `auth`); PowerSync https://docs.powersync.com/self-hosting/getting-started , https://github.com/powersync-ja/powersync-service ; Electric https://electric-sql.com/ , https://electric-sql.com/docs/guides/auth ; LiveStore https://docs.livestore.dev/ ; Jazz https://jazz.tools/docs ; Automerge https://automerge.org/docs/hello/ ; Yjs https://github.com/yjs/yjs/blob/main/LICENSE . Versions from the npm registry on 2026-12-08.

What each kind of operator needs (analysis):

- **One small school, self-hosting**: one server, one Postgres, nightly plus continuous off-site backups (WAL archive or pgBackRest/Litestream equivalent), and a tested restore. A warm standby is optional. Downtime of an hour on a school day is a nuisance, not a disaster; lost grades are a disaster. Backups matter more than failover.
- **Multi-tenant host**: managed Postgres or a primary plus streaming replica with automated failover, per-school backups and export, per-school deletion, and an audit log. P2P makes every one of these harder.

## 5. Verdict (analysis)

1. **Core: no P2P.** A server-authoritative TypeScript app on Postgres. "Multiple servers" means a Postgres replica plus off-site backups, not peers.
2. **Design in from day one: a server-authoritative sync engine** for the web and mobile clients, so pages load instantly and survive patchy classroom Wi-Fi. Zero is the closest fit to a TypeScript + Postgres stack (permissions as server code, 1.x, Apache-2.0); PowerSync is the alternative if offline writes on mobile matter more. Both keep the server as the source of truth, so correction, deletion and revocation still work.
3. **Use CRDTs only inside documents**, such as Yjs for collaborative lesson plans or shared notes, stored and authorized by the server.
4. **Optional module later: iroh** for large media distribution on the school LAN or linking an on-site box to the cloud. Avoid Pears/Holepunch for the platform: it is a whole runtime and data model, and its append-only, everyone-holds-a-copy design conflicts with record correction and deletion.
