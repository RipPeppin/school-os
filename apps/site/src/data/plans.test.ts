import { expect, test } from "vitest";
import { dollars, yearlyPrice } from "./plans.ts";

test("the yearly price is $24 a student, and never under $1,800", () => {
  expect([1, 75, 76, 100, 250].map((students) => dollars(yearlyPrice(students)))).toEqual([
    "$1,800",
    "$1,800",
    "$1,824",
    "$2,400",
    "$6,000",
  ]);
});
