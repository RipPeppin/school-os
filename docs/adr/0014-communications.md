# 0014. Built-in staff conversations and shared school records

Accepted 2026-12-17 · [Product decisions](../communications/README.md) · [Delivery](../communications/delivery.md)

A teacher needs to find an answer without following dozens of channels. A family must never receive the staff discussion behind an announcement. A second mandatory chat server would duplicate identities, enrolment changes and oversight.

## Decision

- Offer Staff Hub as an optional first-party module. Keep household messages and official announcements independently operable. External Zulip (#28) is an optional bridge. Notifications remain core (ADR 0005).
- Staff groups define audiences. Topics carry stable identities independent of names and channels. Membership, history windows and the linked resource's own authorisation constrain access. A link conveys no authority. One record can reference multiple isolated discussions. Keep household participants and exceptional oversight under [privacy policy](../privacy.md) and ADR 0007.
- Keep a small typed boundary for resolving references, checking actions and delivering events through the existing contract and hooks (ADR 0002). The owning module validates and commits a vote, task, RSVP or approval. A message renders its authorised state. Avoid duplicate records and cross-module table reads. Disabled modules leave safe, usable conversation history.
- Share file access, search filtering and delivery behaviour across clients. Keep provider adapters replaceable. Apply the deletion test before introducing a package or service. Queue permitted offline work under ADR 0003. Recheck identity, audience, state and replay keys before accepting a retry. Resync missed updates from authoritative state.
- Separate deterministic commands from optional AI. A worker requests scoped actions through the same controls as people. A published action retains human or configured automation provenance. AI availability cannot be a prerequisite for chat.

## Consequences

Test revocation across previews, search, media, exports, notifications and reconnects. Preserve existing school data on upgrades. A topic move cannot widen access silently. Private work cannot inherit a public board audience.

Transport, index, storage provider, codecs, automation engine and model routing remain open. Use the [research plan](../communications/delivery.md) to benchmark the simplest deployment first. Record separate ADRs for consequential technology choices when evidence exists.
