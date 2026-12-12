import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
for (const folder of ["src", "scripts", "test"]) {
  for (const name of readdirSync(folder).filter((file) => /\.(mjs|ts)$/.test(file))) {
    const { status } = spawnSync(process.execPath, ["--check", folder + "/" + name], { stdio: "inherit" });
    if (status) process.exit(status);
  }
}
