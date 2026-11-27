/** Side-effect import: loads the repo-root .env before anything reads env vars. */
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// This file lives at packages/db/migrate → repo root is three levels up.
export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

config({ path: join(repoRoot, ".env") });

export const exportDir = join(repoRoot, "data", "ecwid-export");
