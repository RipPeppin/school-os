import { describe, expect, it } from "vitest";
import { navFor, type Person } from "@school-os/contract";
import { manifests } from "./menu.ts";

// #26 "done means": each role and each admin permission set sees only its own menu.
const person = (role: Person["role"], permissions: Person["permissions"] = []): Person => ({
  id: "p",
  schoolId: "s",
  givenName: "A",
  familyName: "B",
  role,
  permissions,
});
const menu = (p: Person) => navFor(manifests, p).map((i) => i.labelKey.slice(4));

describe("menus by role (#26)", () => {
  it("shows each role only its own entries", () => {
    expect(menu(person("parent"))).toEqual(["home", "grades", "messages", "calendar"]);
    expect(menu(person("student"))).toEqual(["home", "grades", "calendar"]);
    expect(menu(person("teacher"))).toEqual([
      "home",
      "classes",
      "messages",
      "calendar",
      "projects",
    ]);
    expect(menu(person("admin", ["principal"]))).toEqual([
      "home",
      "messages",
      "calendar",
      "projects",
    ]);
    expect(menu(person("admin", ["billing"]))).toEqual(["home", "calendar", "projects"]);
  });
});
