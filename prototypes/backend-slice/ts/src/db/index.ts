import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";

export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/ts";
export const db = drizzle(DATABASE_URL, { schema });
export { schema };
