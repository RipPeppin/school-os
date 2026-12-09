import { describe, expect, it } from "vitest";
import { isUnread } from "./threads.ts";

const message = (authorId: string, sentAt: string) => ({ id: sentAt, authorId, body: "", sentAt });

describe("isUnread", () => {
  it("is unread when someone else wrote after the person last opened it", () => {
    const thread = { messages: [message("other", "2026-12-09T10:00")], readAt: {} };
    expect(isUnread(thread, "me")).toBe(true);
    expect(isUnread({ ...thread, readAt: { me: "2026-12-09T09:00" } }, "me")).toBe(true);
    expect(isUnread({ ...thread, readAt: { me: "2026-12-09T11:00" } }, "me")).toBe(false);
  });

  it("is read when the person wrote last", () => {
    expect(isUnread({ messages: [message("me", "2026-12-09T10:00")], readAt: {} }, "me")).toBe(
      false,
    );
  });
});
