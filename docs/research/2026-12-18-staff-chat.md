# How can a teacher arrange lunch cover and find the answer later?

Checked 18 December 2026 for [#619](https://github.com/Today20092/school-os/issues/619), [#418](https://github.com/Today20092/school-os/issues/418) and the [communications map](https://github.com/Today20092/school-os/issues/398). See [ADR 0014](../adr/0014-communications.md).

**Recommendation.** Open on an inbox with recent activity. Show the audience and the people who can read the discussion before sending. A teacher can skip the title, quote a sentence, mark a topic resolved and follow a link back to the decision. Keep the channel and recent chat views available as personal preferences.

**Replaced on 2026-12-22 (issue #748).** The three layouts and the Activity tab are gone: Staff Hub opens on one front page. The measurements below are of the earlier screen.

**Limits.** The vendor comparisons below trace first-party instructions. We did not sign into other services, test their current Arabic mobile builds or check their compliance. Some WhatsApp Help pages returned only indexed excerpts. A licence or a free plan does not settle a school's total operating cost. The browser runs below used the local application and generated people. They do not measure how long a new teacher takes to learn it or what a screen reader actually announces.

## One change of duty

Sara needs someone on the west gate on Thursday. She types Grade 6, checks the six people who will see the request, attaches the duty picture and mentions Imran. Imran catches up later on his phone, quotes the sentence he can cover and replies. Sara records who will cover, then follows the reply link when she returns on desktop. A principal outside the team must not see that exchange. A principal's lunch poll belongs in All staff, separately.

### Patterns worth keeping

- **Zulip.** Choose the channel and topic, then catch up by unread topic in the [inbox](https://zulip.com/help/inbox). On desktop [quote the selection](https://zulip.com/help/quote-or-forward-a-message) with the menu or keyboard. On phone or desktop [mark the topic resolved](https://zulip.com/help/resolve-a-topic). A [message link](https://zulip.com/help/link-to-a-message-or-conversation) survives a move. Keep that link and the explicit finish. A mandatory filing step would slow a teacher between classes.
- **Telegram.** [Group topics](https://telegram.org/blog/topics-in-groups-collectible-usernames) separate unrelated questions. On a phone, drag across part of a message and quote it. Tap the quote to [return to the passage](https://telegram.org/blog/reply-revolution). Desktop can open a [message link](https://core.telegram.org/api/links). A [named poll](https://telegram.org/blog/polls-2-0-vmq) works for lunch orders. A reaction alone leaves the duty decision ambiguous. Keep the quote, highlighting and a visible button for people who cannot drag.
- **Slack.** Start a [thread](https://slack.com/help/articles/115000769927-Use-threads-to-organize-discussions-) under the channel post. Scan [unreads](https://slack.com/help/articles/226410907-View-all-your-unread-messages), reply in context and [share the original](https://slack.com/help/articles/203274767-Share-links-to-messages) for the next shift. Quote the useful line with attribution. Reactions or a copied summary alone cannot move the issue out of the active list. Keep the catch-up view and show the destination above each inline reply.
- **Teams.** [Reply to the channel post](https://support.microsoft.com/en-us/teams/teams-channels/send-or-reply-to-a-channel-message-in-microsoft-teams), [follow the thread](https://support.microsoft.com/en-us/teams/teams-channels/follow-threads-in-microsoft-teams), and [copy the message link](https://support.microsoft.com/en-us/teams/chat/share-a-link-to-a-specific-message). The [specific-message reply](https://support.microsoft.com/en-gb/office/reply-to-a-specific-message-in-chat-940c614c-4f07-41d4-850b-90f11da8329b) applies to chat. Avoid making someone guess whether the answer lives in chat or a channel. Keep a single read position and the same message in both views.
- **WhatsApp.** In the [group](https://blog.whatsapp.com/never-miss-what-matters-in-your-group-chats), [reply to the request](https://faq.whatsapp.com/3240283752856917) and send the picture with context. [Captions and poll search](https://about.fb.com/news/2023/05/whatsapp-polls-updates-sharing-with-captions/) make the vote easier to find when catching up. We could not confirm a durable, access-checked link back to a resolved topic across phone and desktop. A second copy of the answer may outlive membership.

### Costs and control

- [Self-hosted Zulip](https://zulip.com/help/self-hosted-billing) is the closest operational reference. Budget for servers, backups, updates and [mobile push](https://zulip.readthedocs.io/en/latest/production/mobile-push-notifications.html). Check eligibility before counting on education pricing for staff-only use.
- A free personal chat app still leaves the school responsible for removal and retention. Telegram [cloud chats](https://telegram.org/faq) sync through Telegram. A WhatsApp [group](https://blog.whatsapp.com/never-miss-what-matters-in-your-group-chats) is outside the staff directory. Removing someone from the roster cannot retract a saved copy.
- [Slack's free history window](https://slack.com/pricing) is 90 days. That is shorter than a school year. Its [language guide](https://slack.com/help/articles/215058658-Manage-your-language-preferences) rules out relying on its layout for Arabic. [Teams education entitlements](https://learn.microsoft.com/en-us/microsoft-365/education/guide/0-start-baseline/baseline-products-features) depend on the tenant. Its [keyboard](https://support.microsoft.com/en-us/teams/teams-channels/navigate-conversations-with-the-keyboard-in-microsoft-teams) and [screen reader](https://support.microsoft.com/en-us/accessibility/teams/use-a-screen-reader-to-chat-in-microsoft-teams) guides are useful checks for keeping message actions reachable.
- Reuse the school's own identity, private storage and database. Do not provision parallel memberships, relay messages externally or expose team names to an outsider. Every link and download must check current access.

## Comparison in the school shell

Reproduce with `pnpm dev:agent` and two browser sessions. Use `staff-math` and `staff-science`. Start the Grade 6 team discussion above without entering a title. Quote a sentence and reply in the second session. In **More options → Change layout**, choose each view. Type `Grade 6`, open the six-person list, close the composer, open the same topic, type a draft, choose **Jump to quote** and go back. Check both the selected message and the draft. Repeat in English and Arabic. For the separate poll and access checks see the Staff Hub journeys in [journeys.e2e.ts](../../apps/web/e2e/journeys.e2e.ts).

| View | Actions to see the six names | English desktop | English phone | Arabic desktop | Arabic phone |
|---|---|---|---|---|---|
| Inbox with activity | New message, type, choose, expand | 264 ms | 303 ms | 344 ms | 359 ms |
| Channels first | Type, choose, new topic, expand | 351 ms | 279 ms | 377 ms | 327 ms |
| Recent chats | New message, type, choose, expand | 248 ms | 218 ms | 287 ms | 272 ms |

Each cell is one warm browser run from selecting the existing row until the reply field was visible, including automation overhead. Desktop was 1260 × 800 and phone was 360 × 780. All twelve attempts reached the intended group, returned to the reply and kept the draft. No horizontal page overflow. The small timing differences are insufficient to rank performance.

Recent chats made a familiar conversation easy to resume. It repeated the channel name when two discussions had the same audience. Channels first helped verify a group but required going back up a level to see other groups. The inbox let Sara read across topics and answer inline on desktop. The phone uses one pane at a time with an explicit return. Keeping **Activity** reachable on the phone matters more here than a few milliseconds.

The first pass exposed a success toast covering the phone reply box, hidden loading indicators on a denied link, and a stale second view of a selected message. The screen now confirms a reply in the conversation, stops loading hidden activity and shows a single active message. A separate principal session saw the Arabic access denial on a private link. Automated keyboard and accessibility checks complement the browser runs. A moderated session with staff using their preferred assistive technology is still needed before making claims about real-world usability.
