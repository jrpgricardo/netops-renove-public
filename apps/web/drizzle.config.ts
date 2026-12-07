import type { Config } from "drizzle-kit";

export default {
  schema: "./lib/db/schema.ts",
  out: "../../db/migrations",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_ADMIN_URL ?? "" },
} satisfies Config;
