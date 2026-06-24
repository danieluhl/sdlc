#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const tsxBin = join(pkgRoot, "node_modules", ".bin", "tsx");
const cli = join(pkgRoot, "src", "cli.ts");

if (!existsSync(tsxBin)) {
  console.error(
    "sdlc dependencies are missing. Run `pnpm install` in:",
    pkgRoot
  );
  process.exit(1);
}

const result = spawnSync(tsxBin, [cli, ...process.argv.slice(2)], {
  stdio: "inherit",
  cwd: process.cwd(),
  env: process.env,
});

process.exit(result.status ?? 1);
