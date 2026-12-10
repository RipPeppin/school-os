import { describe, expect, it } from "vitest";
import { PushSubscription } from "./schemas.ts";

describe("push subscriptions", () => {
  const keys = { p256dh: "k", auth: "a" };
  it.each([
    "http://push.example/x",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost:5432/x",
    "https://10.0.0.5/x",
  ])("refuses %s, which would point the server at its own network", (endpoint) => {
    expect(PushSubscription.safeParse({ endpoint, keys }).success).toBe(false);
  });
  it("accepts a public push service", () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
    expect(PushSubscription.safeParse({ endpoint, keys }).success).toBe(true);
  });
});
