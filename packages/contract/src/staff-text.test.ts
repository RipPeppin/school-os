import { expect, it } from "vitest";
import { hubPlain, hubTitle } from "./staff-text.ts";

it("quotes formatting across languages without changing identifiers or code", () => {
  expect(hubPlain("**North _gate_** at ++noon++ · ~~صباحًا~~")).toBe("North gate at noon · صباحًا");
  expect(hubPlain("Meet **هنا** at `A_B_C` or grade_6_rota.")).toBe(
    "Meet هنا at A_B_C or grade_6_rota.",
  );
  expect(hubPlain("**مناوبة** _الغداء_ عند ++البوابة++")).toBe("مناوبة الغداء عند البوابة");
  expect(hubPlain("**Check** `*literal*` before **lunch**")).toBe("Check *literal* before lunch");
  expect(hubPlain("Check https://example.org/gate_a_b tomorrow")).toBe(
    "Check https://example.org/gate_a_b tomorrow",
  );
});

it("only attributes the visible link label and keeps line breaks in lists", () => {
  const note =
    "Open [the duty list](https://example.org/hidden_target).\n- North gate\n- Courtyard";
  expect(hubTitle(note)).toBe("Open the duty list.");
  expect(hubPlain(note)).not.toContain("hidden_target");
  expect(hubPlain(note)).toContain("North gate\nCourtyard");
  expect(hubTitle("**مناوبة الغداء**؟ تطوّع هنا")).toBe("مناوبة الغداء؟");
});
