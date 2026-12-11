// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Google consent for the Classroom import (issues 22 and 132):
// only the connect flow asks for offline access, and it only sends the browser back to a path on this site.
import { DEMO } from "@school-os/fake-data";
import { afterAll, beforeAll, expect, it } from "vitest";
import { cookieOf, FAKE_SCHOOL_NOW, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describePostgres("Classroom connect on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let closeAll: () => Promise<void>;
  const dbs = suiteDatabases("classroom_connect");

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    process.env["GOOGLE_CLIENT_ID"] = "client-id";
    process.env["GOOGLE_CLIENT_SECRET"] = "client-secret";
    process.env["GOOGLE_CLASSROOM_IMPORT"] = "on";
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    ({ app } = await import("./app.ts"));
    const index = await import("./db/index.ts");
    closeAll = index.closeAll;
    await (
      await import("./db/seed.ts")
    ).seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
  }, 60_000);
  afterAll(async () => {
    await closeAll();
    await dbs.drop();
  }, 60_000);

  const post = (path: string, body: unknown, cookie = "") =>
    app.fetch(
      new Request(`http://localhost${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      }),
    );
  const teacherCookie = async () =>
    cookieOf(await post("/auth/dev/sign-in", { personId: DEMO.teacher }));

  it("asks Google for offline access only when a teacher connects Classroom", async () => {
    const res = await post("/auth/sign-in/social", {
      provider: "google",
      callbackURL: "/",
      disableRedirect: true,
    });
    const body: unknown = await res.json();
    const signIn = new URL(String(body && typeof body === "object" && Reflect.get(body, "url")));
    expect(signIn.searchParams.get("access_type")).toBeNull();

    const connect = await app.fetch(
      new Request("http://localhost/classroom/connect?returnTo=/import", {
        headers: { cookie: await teacherCookie() },
      }),
    );
    expect(connect.status).toBe(302);
    const consent = new URL(connect.headers.get("location") ?? "");
    expect(consent.searchParams.get("access_type")).toBe("offline");
    expect(consent.searchParams.get("prompt")).toBe("consent");
  });

  it("stores Google tokens encrypted", async () => {
    const { authFor } = await import("./auth.ts");
    const school = await (await import("./db/index.ts")).schoolForHost("localhost");
    if (!school) throw new Error("The seeded school is missing.");
    const { options } = await authFor(school).$context;
    expect(options.account?.encryptOAuthTokens).toBe(true);
  });

  it.each(["//evil.com", "/\\evil.com", "/\t/evil.com"])(
    "refuses to send the browser back to %j",
    async (returnTo) => {
      const res = await app.fetch(
        new Request(`http://localhost/classroom/connect?returnTo=${encodeURIComponent(returnTo)}`, {
          headers: { cookie: await teacherCookie() },
        }),
      );
      expect(res.status).toBe(400);
    },
  );
});
