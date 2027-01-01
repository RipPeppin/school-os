import { describe, expect, it } from "vitest";
import { parseConfig, productionProblems } from "./config.ts";

const ready = {
  CONTROL_DATABASE_URL: "postgres://postgres:pw@db:5432/school_os_control",
  BETTER_AUTH_SECRET: "q7Vb2kLx9Zr4Tn8Wm1Pc6Hy3Jd5Fs0Ga",
  SMTP_URL: "smtp://mail",
  MAIL_FROM: "school-os <office@school.test>",
};
const problems = (env: Record<string, string>) => productionProblems(parseConfig(env));

describe("server config", () => {
  it("treats an unset NODE_ENV as production, so dev conveniences fail closed", () => {
    expect(parseConfig({}).dev).toBe(false);
    expect(parseConfig({ NODE_ENV: "production" }).dev).toBe(false);
    expect(parseConfig({ NODE_ENV: "development" }).dev).toBe(true);
    expect(parseConfig({ NODE_ENV: "test" }).dev).toBe(true);
  });

  it("accepts the hosted pool count within the connection budget", () => {
    expect(parseConfig({}).MAX_SCHOOL_POOLS).toBe(7);
    expect(parseConfig({ MAX_SCHOOL_POOLS: "12" }).MAX_SCHOOL_POOLS).toBe(12);
    expect(() => parseConfig({ MAX_SCHOOL_POOLS: "13" })).toThrow(/MAX_SCHOOL_POOLS/);
  });

  it("refuses to start production without the control database, a secret and email", () => {
    expect(problems({})).toEqual([
      expect.stringMatching(/^Set CONTROL_DATABASE_URL/),
      expect.stringMatching(/^Set BETTER_AUTH_SECRET/),
      expect.stringMatching(/^Set SMTP_URL/),
      expect.stringMatching(/^Set MAIL_FROM/),
    ]);
    expect(problems({ NODE_ENV: "development" })).toEqual([]);
    expect(problems(ready)).toEqual([]);
  });

  it("refuses placeholder secrets and malformed URLs, without echoing the values", () => {
    for (const secret of ["change-me-change-me-change-me-12345", "a".repeat(40)])
      expect(problems({ ...ready, BETTER_AUTH_SECRET: secret })).toEqual([
        expect.stringMatching(/placeholder/),
      ]);
    const bad = problems({
      ...ready,
      CONTROL_DATABASE_URL: "localhost:5432/control",
      SMTP_URL: "mail.example.test",
      TRUSTED_ORIGINS: "https://a.test, https://b.test",
    });
    expect(bad).toHaveLength(3);
    expect(bad.join(" ")).not.toContain("mail.example.test");
  });

  it("refuses half-configured providers", () => {
    expect(problems({ ...ready, GOOGLE_CLIENT_ID: "id" })).toEqual([
      "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET together, or none of them.",
    ]);
    expect(problems({ ...ready, GOOGLE_CLASSROOM_IMPORT: "on" })).toEqual([
      "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET with GOOGLE_CLASSROOM_IMPORT.",
    ]);
    expect(problems({ ...ready, VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "k" })).toEqual([
      "Set VAPID_SUBJECT with VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.",
    ]);
    expect(problems({ ...ready, TWILIO_ACCOUNT_SID: "s", TWILIO_FROM: "+1" })).toHaveLength(1);
    expect(problems({ ...ready, AWS_ACCESS_KEY_ID: "k" })).toHaveLength(1);
    expect(problems({ ...ready, RESTIC_REPOSITORY: "s3:https://s3.test/b" })).toEqual([
      "Set RESTIC_REPOSITORY, RESTIC_PASSWORD together, or none of them.",
    ]);
    expect(problems({ ...ready, S3_ENDPOINT: "https://s3.test" })).toEqual([
      "Set S3_BUCKET with S3_ENDPOINT.",
    ]);
    expect(
      problems({
        ...ready,
        TWILIO_ACCOUNT_SID: "s",
        TWILIO_AUTH_TOKEN: "t",
        TWILIO_FROM: "+1",
        S3_BUCKET: "b",
        S3_REGION: "auto",
        TRUSTED_ORIGINS: "https://a.test,https://b.test",
      }),
    ).toEqual([]);
  });

  it("reads empty variables as unset and rejects a short secret", () => {
    expect(parseConfig({ SMTP_URL: "" }).SMTP_URL).toBeUndefined();
    expect(() => parseConfig({ BETTER_AUTH_SECRET: "short" })).toThrow(/32 characters/);
    expect(parseConfig({ PORT: "8080" }).PORT).toBe(8080);
  });
});
