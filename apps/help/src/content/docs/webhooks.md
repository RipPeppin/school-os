---
title: "How do I send school events to another system?"
---

Only the principal can do this. A webhook sends an event to another system when the event happens. For example, it sends "attendance recorded" to an n8n or Zapier flow.

1. In the other system, make a webhook trigger and copy its address.
2. In school-os, open **Webhooks** in the menu.
3. Under **Add an address**, paste the address. Tick the events to send.
4. Tap **Add address**.
5. Copy the **signing secret** into the other system. School-os shows it only once.
6. To check that events arrive, tap **Send a test event**.

Events contain record numbers. They never contain names or grades.

## If something goes wrong

- If the other system is down, school-os tries again for about 3 days.
- **Recent deliveries** shows each try. To send one again now, tap **Resend**.
- To stop sending but keep the address, tap **Pause**.

School-os refuses an address on the school's own network. To allow it, tick the box that says it is on your network.
