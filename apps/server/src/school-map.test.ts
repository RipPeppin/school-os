import { describe, expect, it } from "vitest";
import * as contract from "@school-os/contract";
import { schoolMap, schoolMapSlice } from "./school-map.ts";

describe("School map", () => {
  it("covers each first-job record and every field of the published schema", () => {
    const schemas = {
      person: contract.Person,
      section: contract.Section,
      studentGroup: contract.StudentGroup,
      staffGroup: contract.StaffGroup,
      staffRole: contract.StaffRole,
      channel: contract.hubChannel,
      topic: contract.hubTopic,
      resolution: contract.hubResolution,
      message: contract.hubMessage,
    };
    expect(schoolMap.map((r) => r.kind).sort()).toEqual(Object.keys(schemas).sort());
    for (const record of schoolMap) {
      expect(record.meaning.trim()).not.toBe("");
      expect(record.guard.trim()).not.toBe("");
      for (const link of record.links) expect(Object.hasOwn(record.fields, link.via)).toBe(true);
      expect(record.terms.length).toBeGreaterThan(0);
      const shape = schemas[record.kind].shape;
      expect(Object.keys(record.fields)).toEqual(Object.keys(shape));
      for (const [name, field] of Object.entries(shape)) {
        expect(field.description?.trim()).toBeTruthy();
        expect(record.fields[name]).toBe(field.description);
      }
    }
    expect(schoolMapSlice("class")[0]?.terms).toEqual(["Section", "Class"]);
  });

  it("keeps the links needed for rosters, permissions and decision history", () => {
    const links = schoolMap.flatMap((r) =>
      r.links.map((l) => r.kind + "." + l.via + " -> " + l.to),
    );
    expect(links).toEqual(
      expect.arrayContaining([
        "person.access -> staffRole",
        "section.teacherIds -> person",
        "section.studentIds -> person",
        "studentGroup.ownerId -> person",
        "studentGroup.studentIds -> person",
        "studentGroup.staffIds -> person",
        "staffGroup.members -> person",
        "staffGroup.roles -> staffRole",
        "channel.members -> person",
        "topic.channelId -> channel",
        "topic.participants -> person",
        "topic.createdBy -> person",
        "topic.resolvedBy -> person",
        "topic.related -> topic",
        "topic.latest -> message",
        "resolution.topicId -> topic",
        "resolution.receipts -> message",
        "resolution.resolvedBy -> person",
        "resolution.reopenedBy -> person",
        "message.topicId -> topic",
        "message.authorId -> person",
        "message.forwardedBy -> person",
        "message.originalId -> message",
        "message.mentions -> person",
        "message.quote -> message",
      ]),
    );
  });

  it("bounds the result and prefers specific matches in either language", () => {
    expect(schoolMapSlice("Who teaches this class?").map((r) => r.kind)).toEqual(["section"]);
    expect(schoolMapSlice("ما القرار في الموضوع؟").map((r) => r.kind)).toEqual([
      "topic",
      "resolution",
    ]);
    expect(schoolMapSlice("decision topic channel message teacher class")).toHaveLength(3);
    expect(schoolMapSlice("Staff Hub topic").map((r) => r.kind)).toEqual(["topic"]);
    expect(schoolMapSlice("Which staff groups can I join?")[0]?.kind).toBe("staffGroup");
    expect(schoolMapSlice("???")).toEqual([]);
    expect(schoolMapSlice("unrelated")).toEqual([]);
  });

  it("adds only matching approved names to this call, with no substring or empty matches", () => {
    const names = [
      { kind: "section", name: "Gr. 8 boys" },
      { kind: "person", name: "Al" },
      { kind: "person", name: "ـ" },
      { kind: "studentGroup", name: "النور" },
    ] as const;
    expect(schoolMapSlice("Tell Alice about GR 8 boys!", names)).toMatchObject([
      { kind: "section", names: ["Gr. 8 boys"] },
    ]);
    expect(schoolMapSlice("النُّور", names)).toMatchObject([
      { kind: "studentGroup", names: ["النور"] },
    ]);
    expect(schoolMapSlice("GR 8 boys")).toEqual([]);
    expect(JSON.stringify(schoolMap)).not.toContain("Gr. 8 boys");
  });
});
