import { ORPCError } from "@orpc/client";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { errorKind, retryQuery } from "./errors.ts";

describe("errorKind", () => {
  it("reads the reason before the code, so a screen can explain the refusal", () => {
    const err = new ORPCError("BAD_REQUEST", {
      message: "That address is on the school's own network.",
      data: { reason: "privateEndpoint" },
    });
    expect(errorKind(err)).toBe("privateEndpoint");
  });

  it("falls back to the code, ignoring data that isn't a known reason", () => {
    expect(errorKind(new ORPCError("BAD_REQUEST", { data: { reason: "made up" } }))).toBe(
      "badRequest",
    );
    expect(errorKind(new ORPCError("UNAUTHORIZED"))).toBe("unauthorized");
    expect(errorKind(new ORPCError("FORBIDDEN"))).toBe("forbidden");
    expect(errorKind(new ORPCError("NOT_FOUND"))).toBe("notFound");
    expect(errorKind(new ORPCError("CONFLICT"))).toBe("conflict");
    expect(errorKind(new ORPCError("TOO_MANY_REQUESTS"))).toBe("tooManyRequests");
    expect(errorKind(new ORPCError("UNPROCESSABLE_CONTENT"))).toBe("badRequest");
    expect(errorKind(new ORPCError("INTERNAL_SERVER_ERROR"))).toBe("server");
    expect(errorKind(new ORPCError("SERVICE_UNAVAILABLE"))).toBe("server");
  });

  it("tells a lost connection from a bug", () => {
    expect(errorKind(new TypeError("Failed to fetch"))).toBe("network");
    expect(errorKind(new Error("boom"))).toBe("unknown");
    expect(errorKind("boom")).toBe("unknown");
  });
});

describe("retryQuery", () => {
  it("retries only network and server failures, at most three times", () => {
    expect(retryQuery(0, new TypeError("Failed to fetch"))).toBe(true);
    expect(retryQuery(2, new ORPCError("INTERNAL_SERVER_ERROR"))).toBe(true);
    expect(retryQuery(3, new ORPCError("INTERNAL_SERVER_ERROR"))).toBe(false);
    for (const code of ["BAD_REQUEST", "UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"] as const)
      expect(retryQuery(0, new ORPCError(code))).toBe(false);
    expect(retryQuery(0, new ORPCError("UNPROCESSABLE_CONTENT"))).toBe(false);
  });

  it("makes a query fail at once on a 403 instead of after retry delays", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: retryQuery } } });
    let calls = 0;
    const result = queryClient.fetchQuery({
      queryKey: ["forbidden"],
      queryFn: () => {
        calls += 1;
        throw new ORPCError("FORBIDDEN");
      },
    });
    await expect(result).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(calls).toBe(1);
  });
});
