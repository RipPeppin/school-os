# school-os: messages and notifications, build or embed

> Historical proposal. #27 selected built-in notifications. [ADR 0014](../adr/0014-communications.md) supersedes the separate Zulip assumption. Oversight requires permission, a reason and an audit entry.

## Not verified

- Which Novu features sit under its enterprise license rather than MIT.
- SMS provider costs.
- Licenses were read from each repo's GitHub metadata and LICENSE files only, not checked package by package.

## Question and answer

**Question (2026-12-08):** how should school-os carry parent–teacher, teacher–student and office messages, and get alerts to parents who don't read email? Zulip stays for staff chat (see `00-admin/staff-communication-proposal/`).

**Answer:** build the messages into school-os as ordinary data, and don't embed a chat server. Deliver them through Web Push to the installed web app, with an email copy as the fallback. Use small open-source pieces for push and live updates.

**Sources:** https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/, https://github.com/web-push-libs/web-push, https://github.com/centrifugal/centrifugo, https://github.com/novuhq/novu, https://github.com/chatscope/chat-ui-kit-react, https://github.com/element-hq/synapse, https://github.com/RocketChat/Rocket.Chat

## What school-os already plans

`school-os/docs/features.md` (private repo) already has:
- **messaging:** parent and teacher conversations, one family per conversation (pilot). The office can read them (pilot). Quiet hours (beta). Students in grades 6–12 write to their teacher (beta). Reply by email (beta).
- **notifications:** an email copy and push alerts to the installed web app (pilot), and a per-person choice of now, daily summary or off (beta).
- No student-to-student chat, because of the safety and privacy risk for children under 13.

## Finding: build messages into school-os, don't embed a chat server

A message here is ordinary school data: a conversation tied to a family or a class, people allowed to see it (including the office), and read receipts. That is a few database tables plus delivery. Embedding a chat server (Matrix, Rocket.Chat, Mattermost, Zulip) would add a second set of accounts and permissions to keep in step with families and classes, a second server to run, and make office oversight harder. Matrix's end-to-end encryption works against "the office can read".

## Open-source pieces

| Need | Piece | License (checked 2026-12-08) | Notes |
|---|---|---|---|
| Push to phones without an app store | Web Push standard (VAPID) | open standard | iPhone supports it for web apps added to the Home Screen since iOS 16.4 ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)). Android and desktop browsers support it in the browser. |
| Send Web Push from a Node server | [web-push](https://github.com/web-push-libs/web-push) | MPL-2.0 | Active (last push 2026-12-07). Other languages have equivalents. |
| Live updates on an open screen | Server-sent events or WebSockets from the app server; [Centrifugo](https://github.com/centrifugal/centrifugo) if a separate real-time server is ever needed | Apache-2.0 | For one school, the app server alone is enough. |
| In-app inbox, digests, per-person settings, email and push in one place | [Novu](https://github.com/novuhq/novu) | MIT core, plus an enterprise license for some packages (`LICENSE-MIT`, `LICENSE-ENTERPRISE`) | Worth comparing against a small built-in version. Unverified: which features sit in the enterprise part. |
| Chat screen parts (React) | [chatscope chat-ui-kit-react](https://github.com/chatscope/chat-ui-kit-react) | MIT | Last push 2025-05; slow. Building the screen from the app's own components may be simpler. |
| Full chat servers (not recommended here) | [Synapse (Matrix)](https://github.com/element-hq/synapse) AGPL-3.0; [Rocket.Chat](https://github.com/RocketChat/Rocket.Chat) MIT, with enterprise folders under another license | | See finding above. |

## Getting parents to see it

- The installable web app with push is the main channel, and it is already in the pilot plan. A store app waits until parents show they need one.
- The email copy is the fallback for parents who never install the app.
- Unverified: SMS. Text messages cost money per message through a provider, so they are left out until a need is shown, for example for urgent notices such as closures.

## Open

- Whether to use Novu or a small built-in notification module. Decide once the backend stack is chosen (school-os issue #20).
