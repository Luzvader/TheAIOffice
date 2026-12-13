import { readFileSync } from "node:fs";
import { createFloorDesigns } from "../src/design-packs.ts";

const floor = createFloorDesigns();
const file = new URL("./design-pack.json", import.meta.url);
const pack = floor.install(readFileSync(file, "utf8"));

// The user selects an office and a desk for the outfit.
const selection = [
  { pack: pack.id, item: "patio" },
  { pack: pack.id, item: "lino", desk: 3 },
];
const preview = floor.preview(selection);
const applied = floor.apply(selection);
const restored = floor.remove(pack.id);
console.log(JSON.stringify({ preview, applied, restored }, null, 2));
