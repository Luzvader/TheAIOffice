import { z } from "zod";

const maxBytes = 64 * 1024;
const maxItems = 64;
const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{M}\p{N} .,'’_()+-]+$/u);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const shape = z.enum(["square", "rectangle", "circle"]);

const officeStyle = z.strictObject({
  wall: color,
  wood: color.optional(),
  plant: z.boolean().optional(),
  art: z.boolean().optional(),
  rug: z.boolean().optional(),
  bouquet: z.boolean().optional(),
});

const furnitureStyle = z
  .strictObject({
    sun: shape,
    moon: shape,
    sunChair: color,
    moonChair: color,
    sofa: color,
    lamp: z.boolean(),
    bookshelf: z.boolean(),
  })
  .partial()
  .refine((style) => Object.keys(style).length > 0);

const itemSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("office"),
    id,
    style: officeStyle,
    furniture: z.array(id).max(maxItems).optional(),
  }),
  z.strictObject({ kind: z.literal("furniture"), id, style: furnitureStyle }),
  z.strictObject({
    kind: z.literal("skin"),
    id,
    color,
    look: z.int().min(0).max(7).optional(),
  }),
]);

const packSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    id,
    revision: z.int().positive(),
    title: label,
    author: label,
    license: label,
    items: z.array(itemSchema).min(1).max(maxItems),
  })
  .refine(({ items }) => {
    const kinds = new Map(items.map((item) => [item.id, item.kind]));
    if (kinds.size !== items.length) return false;
    return items.every((item) => {
      if (item.kind !== "office" || !item.furniture) return true;
      return (
        new Set(item.furniture).size === item.furniture.length &&
        item.furniture.every((ref) => kinds.get(ref) === "furniture")
      );
    });
  });

export type DesignPack = z.infer<typeof packSchema>;

// The same boundary handles local files and future catalog downloads.
export function parseDesignPack(text: string): DesignPack {
  if (
    typeof text !== "string" ||
    text.length > maxBytes ||
    new TextEncoder().encode(text).length > maxBytes
  ) {
    throw new Error("INVALID_DESIGN_PACK");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("INVALID_DESIGN_PACK");
  }
  const parsed = packSchema.safeParse(raw);
  if (!parsed.success) throw new Error("INVALID_DESIGN_PACK");
  return parsed.data;
}

const selectionSchema = z
  .array(
    z.strictObject({
      pack: id,
      item: id,
      desk: z.int().positive().optional(),
    }),
  )
  .max(maxItems);

export type DesignSelection = z.infer<typeof selectionSchema>;
type Appearance = { id: number; color: number; look?: number };
export type DesignOverlay = {
  style: Partial<z.infer<typeof officeStyle> & z.infer<typeof furnitureStyle>>;
  people: Appearance[];
};

// Create a fresh instance per authorized workspace, project and floor.
// The host owns the base design, desk membership and write permissions.
export function createFloorDesigns() {
  const packs = new Map<string, DesignPack>();
  let active: DesignSelection = [];

  function compose(selection: DesignSelection): DesignOverlay {
    const style: DesignOverlay["style"] = {};
    const people = new Map<number, Appearance>();
    for (const { pack, item, desk } of selection) {
      const items = packs.get(pack)?.items;
      const asset = items?.find((entry) => entry.id === item);
      if (!asset || !items) throw new Error("INVALID_DESIGN_SELECTION");
      if (asset.kind === "skin") {
        if (desk === undefined) throw new Error("INVALID_DESIGN_SELECTION");
        // Floor plans number looks from 0, the scene numbers them from 1.
        const appearance: Appearance = {
          id: desk,
          color: Number.parseInt(asset.color.slice(1), 16),
        };
        if (asset.look !== undefined) appearance.look = asset.look + 1;
        people.set(desk, appearance);
      } else {
        if (desk !== undefined) throw new Error("INVALID_DESIGN_SELECTION");
        Object.assign(style, asset.style);
        if (asset.kind === "office") {
          for (const ref of asset.furniture ?? []) {
            const piece = items.find((entry) => entry.id === ref);
            if (piece?.kind === "furniture") Object.assign(style, piece.style);
          }
        }
      }
    }
    return { style, people: [...people.values()] };
  }

  function select(selection: DesignSelection, apply: boolean) {
    const parsed = selectionSchema.safeParse(selection);
    if (!parsed.success) throw new Error("INVALID_DESIGN_SELECTION");
    const overlay = compose(parsed.data);
    if (apply) active = parsed.data;
    return overlay;
  }

  return {
    install(text: string) {
      const pack = parseDesignPack(text);
      if (packs.has(pack.id)) throw new Error("DESIGN_PACK_CONFLICT");
      packs.set(pack.id, pack);
      return structuredClone(pack);
    },
    preview: (selection: DesignSelection) => select(selection, false),
    apply: (selection: DesignSelection) => select(selection, true),
    current: () => compose(active),
    remove(packId: string) {
      active = active.filter((entry) => entry.pack !== packId);
      packs.delete(packId);
      return compose(active);
    },
  };
}
