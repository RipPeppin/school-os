// The journeys share one school. Changing who is on staff changes who reads "All staff", and Staff Hub then
// rightly holds back every message being written to it elsewhere, which fails whichever journey was writing.
// So such a journey is tagged @staffing and runs after the rest, and this fails the run if one isn't.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { z } from "zod";
import { signIn } from "./sign-in.ts";

const Readers = z.object({ id: z.string(), audience: z.string(), members: z.array(z.string()) });

/**
 * Who reads "All staff", with the token a message is written for. Both are the same again once someone
 * added is removed, so this can't catch a journey that undoes its own change: tag that one too.
 */
async function allStaff(page: Page) {
  await signIn(page, "staff-principal");
  const response = await page.request.get("/api/staff-hub/directory");
  const { channels } = z.object({ channels: z.array(Readers) }).parse(await response.json());
  return Readers.parse(channels.find((channel) => channel.id === "staff"));
}

const noted = () => join(test.info().project.outputDir, "all-staff.json");

test("note who reads All staff", async ({ page }) => {
  const readers = await allStaff(page);
  await mkdir(test.info().project.outputDir, { recursive: true });
  await writeFile(noted(), JSON.stringify(readers));
});

test("the journeys left All staff as they found it", async ({ page }) => {
  const before = Readers.parse(JSON.parse(await readFile(noted(), "utf8")));
  expect(
    await allStaff(page),
    "A journey changed who is on staff without @staffing in its title. Tag it: see the members that differ.",
  ).toEqual(before);
});
