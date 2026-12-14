import { expect, it } from "vitest";
import { isStaleTestDatabase } from "./test-databases.ts";

const now = Date.UTC(2026, 11, 14);
const stamp = (hoursAgo: number) => (now - hoursAgo * 3_600_000).toString(36);

it.each([
  `school_os_import_control_6424_${stamp(7)}`,
  `school_os_admin_test_control_${stamp(48)}`,
  `school_os_audit_test_6424_${now - 7 * 3_600_000}`,
])("drops %s, left by an old test run", (name) => {
  expect(isStaleTestDatabase(name, now)).toBe(true);
});

it.each([
  `school_os_import_control_6424_${stamp(1)}`,
  "school_os_dev_ee9b9dd0",
  "school_os_dev_ee9b9dd0_control",
  "school_os_e2e",
  "school_os_control",
  "school_os_al_memorial",
  "postgres",
])("keeps %s", (name) => {
  expect(isStaleTestDatabase(name, now)).toBe(false);
});
