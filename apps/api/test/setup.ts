import { existsSync, readFileSync } from "fs";
import { join } from "path";

const envPath = join(__dirname, "..", ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2];
    }
  }
}
process.env.SESSION_SECRET ||= "jest-session-secret-0123456789abcdef-0123456789";
