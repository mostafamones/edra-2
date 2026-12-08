// The loading SQL with its v8 curriculum fragment inlined (the Management API runs one plain SQL text).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (name) => readFileSync(fileURLToPath(new URL(`./sql/${name}`, import.meta.url)), "utf8");

export function loadScript() {
  const script = read("load.sql");
  const marker = "-- @include curriculum.sql\n";
  if (script.split(marker).length !== 2) throw new Error("load.sql must include the curriculum fragment exactly once");
  return script.replace(marker, read("curriculum.sql"));
}

export const sqlFile = read;
