import { readFile, writeFile } from "node:fs/promises";

import { COMMANDS } from "../src/reference.ts";

const START = "<!-- command-table:start -->";
const END = "<!-- command-table:end -->";
const cell = (s: string) => s.replaceAll("|", "\\|");

function table(): string {
  const rows = COMMANDS.map(
    (c) =>
      `| \`${cell(c.syntax)}\` | ${cell(c.use)} | ${cell(c.source)} | ${c.hardware === "verified" ? "verified" : "**unverified**"} |`,
  );
  return ["| Syntax | Used for | Source | Hardware |", "|---|---|---|---|", ...rows].join("\n");
}

const generated = `${START}\n\n${table()}\n\n${END}`;
const readme = await readFile("README.md", "utf8");
const start = readme.indexOf(START);
const end = readme.indexOf(END);
if (start < 0 || end < 0) throw new Error("README.md has no command-table markers");
const updated = readme.slice(0, start) + generated + readme.slice(end + END.length);

if (process.argv.includes("--check")) {
  if (updated !== readme) {
    console.error("README.md command table is out of date. Run: pnpm run docs:commands");
    process.exit(1);
  }
} else {
  await writeFile("README.md", updated, "utf8");
}
