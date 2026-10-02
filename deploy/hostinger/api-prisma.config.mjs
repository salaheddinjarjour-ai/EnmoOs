// packages/db/prisma.config.ts for the Hostinger API package: the same schema and migrations,
// without the dotenv/tsx dev tooling. DATABASE_URL comes from the web app's environment.
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL },
});
