// Emergency alerts (issue 23): which SMS sender each environment gets.
import { describe, expect, it } from "vitest";
import { alertSms, dryRunSms } from "./alerts.ts";
import { parseConfig } from "./config.ts";

describe("the alert SMS sender", () => {
  const twilio = { TWILIO_ACCOUNT_SID: "s", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+1" };
  it("texts nobody in development and tests", () => {
    expect(alertSms(parseConfig({ NODE_ENV: "test", ...twilio }))).toBe(dryRunSms);
    expect(alertSms(parseConfig({ NODE_ENV: "development" }))).toBe(dryRunSms);
  });
  it("fails closed in production without a provider, and uses the configured one", () => {
    expect(alertSms(parseConfig({}))).toBeUndefined();
    const live = alertSms(parseConfig(twilio));
    expect(live).toBeTypeOf("function");
    expect(live).not.toBe(dryRunSms);
  });
});
