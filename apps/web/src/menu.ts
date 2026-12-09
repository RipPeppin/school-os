import { manifest as attendance } from "@school-os/module-attendance";
import { manifest as calendar } from "@school-os/module-calendar";
import { manifest as home } from "@school-os/module-home";
import { manifest as gradebook } from "@school-os/module-gradebook";
import { manifest as messages } from "@school-os/module-messages";
import { manifest as projects } from "@school-os/module-projects";
import { manifest as roster } from "@school-os/module-roster";
import { manifest as core } from "./core/manifest.ts";

/** Menu order. A module only shows for the roles its manifest names (ADR 0005). */
export const manifests = [core, home, roster, gradebook, attendance, messages, calendar, projects];
