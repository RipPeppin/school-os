import { describe, expect, it } from "vitest";
import { fingerprint, restoreClassroom, restoreDecisions, savedReview } from "./review-memory.ts";

describe("review choices kept for an interrupted import (#22)", () => {
  it("brings back the choices made for the same file and mapping", async () => {
    const file = await fingerprint("a,b\n1,2", { student_given_name: "First" });
    const saved = savedReview(file, { "dup-3": "skip", "phone-x": "join" });
    expect(restoreDecisions(saved, file, ["dup-3", "phone-x"])).toEqual({
      "dup-3": "skip",
      "phone-x": "join",
    });
  });

  it("brings back nothing for another file, another mapping, or a case the file no longer has", async () => {
    const file = await fingerprint("a,b\n1,2", {});
    const saved = savedReview(file, { "dup-3": "skip", "dup-4": "add" });
    expect(restoreDecisions(saved, await fingerprint("a,b\n1,3", {}), ["dup-3"])).toEqual({});
    expect(restoreDecisions(saved, await fingerprint("a,b\n1,2", { x: "a" }), ["dup-3"])).toEqual(
      {},
    );
    expect(restoreDecisions(saved, file, ["dup-3"])).toEqual({ "dup-3": "skip" });
  });

  it("ignores saved text it can't read", async () => {
    const file = await fingerprint("a", {});
    expect(restoreDecisions("", file, ["dup-3"])).toEqual({});
    expect(restoreDecisions("{not json", file, ["dup-3"])).toEqual({});
    expect(
      restoreDecisions(JSON.stringify({ file, decisions: { "dup-3": "delete" } }), file, ["dup-3"]),
    ).toEqual({});
  });
});

describe("Classroom review choices kept for resuming (#22)", () => {
  it("brings back the teacher's choices, and nothing it can't read", () => {
    const choices = [
      { kind: "student" as const, userId: "u2", choice: "skip" as const },
      { kind: "mapCategory" as const, categoryId: "k2", to: "c-q" },
    ];
    expect(restoreClassroom(JSON.stringify(choices))).toEqual(choices);
    expect(restoreClassroom("")).toEqual([]);
    expect(restoreClassroom("{not json")).toEqual([]);
    expect(
      restoreClassroom(JSON.stringify([{ kind: "student", userId: "u2", choice: "delete" }])),
    ).toEqual([]);
  });
});
