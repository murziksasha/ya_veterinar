/* eslint-disable */
// Sets the password of the application role (vetsync_app) from APP_DB_PASSWORD.
// Runs as the migration owner (DIRECT_URL) after `prisma migrate deploy`.
// The password never appears in migrations or in the repository.
const { existsSync, readFileSync } = require("fs");
const { join } = require("path");
const { PrismaClient } = require("@prisma/client");

const envFile = join(__dirname, "..", ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2];
    }
  }
}

async function main() {
  const password = process.env.APP_DB_PASSWORD;
  const url = process.env.DIRECT_URL;
  if (!url) {
    throw new Error("DIRECT_URL is required");
  }
  if (!password || password.length < 16) {
    throw new Error("APP_DB_PASSWORD is required (at least 16 characters)");
  }
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('vetsync.app_password', ${password}, true)`;
      await tx.$executeRawUnsafe(
        "DO $$ BEGIN EXECUTE format('ALTER ROLE vetsync_app PASSWORD %L', current_setting('vetsync.app_password')); END $$",
      );
    });
    console.log("vetsync_app password updated");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
