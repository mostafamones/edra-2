export const description = "Give curriculum sections varied artwork (or clear it) in the synthetic academy's open year";
export const writes = true;
export const params = {
  level: { description: "Only sections of this level ID (default: every level)" },
  subject: { description: "Artwork subject to draw from, or all", choices: ["all", "physics", "mathematics", "chemistry", "biology", "languages", "coding", "abstract"], default: "all" },
  color: { description: "own keeps each artwork's color; otherwise a #rrggbb applied to every section", default: "own" },
  only: { description: "missing fills sections without artwork; all replaces every matching section", choices: ["missing", "all"], default: "missing" },
  clear: { description: "yes removes artwork from the matching sections instead", choices: ["no", "yes"], default: "no" },
};

/** A stable pick per section, so reruns assign the same artwork and neighbours differ. */
function pick(list, id) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return list[hash % list.length];
}

export default async function run(ctx, { level, subject, color, only, clear }) {
  const own = color === "own";
  if (!own && !/^#[0-9a-f]{6}$/.test(color)) throw new Error("color must be own or a lowercase #rrggbb");
  const sections = await ctx.call("sections", level ? { levelId: level } : {});
  const artworks = (await ctx.call("artworks", {})).filter((artwork) => subject === "all" || artwork.subject === subject);
  if (!artworks.length) throw new Error(`No artwork for subject ${subject}`);

  const targets = sections.filter((section) => clear === "yes" ? section.artwork !== null : only === "all" || section.artwork === null);
  if (!targets.length) return { sections: 0, outcome: "nothing to change" };
  const changes = targets.map((section) => clear === "yes"
    ? { sectionId: section.id, artwork: null, color: null }
    : { sectionId: section.id, artwork: pick(artworks, section.id).id, color: own ? null : color });
  ctx.log(`${clear === "yes" ? "Clearing" : "Setting"} artwork on ${changes.length} of ${sections.length} sections`);

  const result = await ctx.call("section-artwork.set", { sections: changes, key: ctx.key("section-artwork") });
  if (!ctx.apply) return result;

  // Read back through the same read Edra's tooling uses and confirm every section and nothing else changed.
  const after = new Map((await ctx.call("sections", level ? { levelId: level } : {})).map((section) => [section.id, section]));
  for (const change of changes) {
    const actual = after.get(change.sectionId);
    if (!actual || actual.artwork !== change.artwork || actual.color !== change.color) throw new Error(`Section ${change.sectionId} does not show the new artwork`);
  }
  const untouched = sections.filter((section) => !changes.some((change) => change.sectionId === section.id));
  for (const section of untouched) {
    const actual = after.get(section.id);
    if (actual && (actual.artwork !== section.artwork || actual.color !== section.color)) throw new Error(`Section ${section.id} changed unexpectedly`);
  }
  return { ...result, verified: true };
}
