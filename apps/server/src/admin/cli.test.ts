// The parts of the command line that need no database: help, usage errors and idempotency identity.
import { describe, expect, it } from "vitest";
import { main, runIdentity } from "./cli.ts";

const run = async (...argv: string[]) => {
  const lines: string[] = [];
  const code = await main(argv, (line) => lines.push(line));
  return { code, out: lines.join("\n") };
};

describe("school-os command line", () => {
  it("prints usage: exit 0 with --help, 2 without a command", async () => {
    const help = await run("--help");
    expect(help.code).toBe(0);
    expect(help.out).toContain("Exit codes: 0 done, 1 failed (see reason), 2 bad usage.");
    expect(help.out).toContain("admin grant-principal --school --person --reason");
    expect((await run()).code).toBe(2);
  });

  it("prints one command's help", async () => {
    const { code, out } = await run("restore", "--help");
    expect(code).toBe(0);
    expect(out).toBe(
      "  restore --file --yes\n      Replace a school's data with a backup.\n      school-os restore --file backups/oak-2026-01-01T00-00-00.000Z.json --yes",
    );
  });

  it("exits 2 with a JSON reason for an unknown command or a missing option", async () => {
    const unknown = await run("frobnicate", "--json");
    expect(unknown.code).toBe(2);
    expect(JSON.parse(unknown.out)).toEqual({
      reason: "unknown_command",
      message: "Unknown command: frobnicate.",
      next: "school-os --help",
    });
    const missing = await run("add-school", "--id", "oak", "--json");
    expect(missing.code).toBe(2);
    expect(JSON.parse(missing.out)).toMatchObject({ reason: "missing_option" });
    const plain = await run("setup", "--school", "oak");
    expect(plain.code).toBe(2);
    expect(plain.out).toBe("--file is required.\nNext: school-os --help");
  });

  it("identifies a run by its command and sorted options, hashing every value", () => {
    const identity = (values: Record<string, unknown>) =>
      runIdentity("add-principal", {
        json: true,
        wait: true,
        "idempotency-key": "k",
        school: "oak",
        email: "head@oak.example.org",
        "given-name": "Sara",
        ...values,
      });
    const hash = "hmac:[0-9a-f]{64}";
    expect(identity({})).toMatch(
      new RegExp(`^add-principal --email=${hash} --given-name=${hash} --school=${hash}$`),
    );
    // No option value (an email, a name, a database password) is kept as typed.
    expect(identity({})).not.toMatch(/head@|Sara|oak/);
    // The same options give the same identity, so a retry still finds its first run.
    expect(identity({ json: false })).toBe(identity({}));
    expect(identity({ email: "other@oak.example.org" })).not.toBe(identity({}));
  });
});
