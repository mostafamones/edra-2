import { artworkPalette, normalizeHex, type ArtworkPalette } from "./palette.ts";

export type BundledArtworkId =
  | "physics/ac-oscillator"
  | "physics/atom"
  | "physics/black-hole"
  | "physics/electric-circuit"
  | "physics/gas-piston"
  | "physics/hydraulic-manometer"
  | "physics/induction-coil"
  | "physics/laser-cavity"
  | "physics/magnetic-field"
  | "physics/microchip-diode"
  | "physics/orbit"
  | "physics/pendulum"
  | "physics/photoelectric-photon"
  | "physics/prism"
  | "physics/projectile"
  | "physics/pulley-system"
  | "physics/solar-turbine"
  | "physics/sound-waves"
  | "physics/spectral-lines"
  | "physics/telescope"
  | "physics/wave-interference"
  | "mathematics/bell-curve"
  | "mathematics/binomial-pascal"
  | "mathematics/complex-plane"
  | "mathematics/force-vectors"
  | "mathematics/integral-area"
  | "mathematics/isometric-blocks"
  | "mathematics/log-exponential"
  | "mathematics/matrix-brackets"
  | "mathematics/mobius-strip"
  | "mathematics/momentum-collision"
  | "mathematics/parabola-roots"
  | "mathematics/regression-scatter"
  | "mathematics/similar-triangles"
  | "mathematics/spatial-vectors"
  | "mathematics/tangent-derivative"
  | "mathematics/unit-circle"
  | "mathematics/venn-diagram"
  | "chemistry/analytical-balance"
  | "chemistry/benzene"
  | "chemistry/crystal-lattice"
  | "chemistry/distillation"
  | "chemistry/equilibrium-arrows"
  | "chemistry/flask"
  | "chemistry/galvanic-cell"
  | "chemistry/molecular-bond"
  | "chemistry/periodic-blocks"
  | "chemistry/polymer-chain"
  | "chemistry/test-tubes"
  | "chemistry/titration"
  | "chemistry/transition-alloy"
  | "biology/antibody-shield"
  | "biology/cell"
  | "biology/cell-division"
  | "biology/double-helix"
  | "biology/ecosystem-cycle"
  | "biology/endocrine-feedback"
  | "biology/enzyme-substrate"
  | "biology/human-heart"
  | "biology/kidney-nephron"
  | "biology/leaf"
  | "biology/microscope"
  | "biology/mitochondria"
  | "biology/mushroom"
  | "biology/neuron"
  | "biology/skeletal-joint"
  | "languages/ampersand"
  | "languages/calligraphy-brush"
  | "languages/conversation"
  | "languages/letterform"
  | "languages/manuscript-scroll"
  | "languages/open-book"
  | "languages/poetic-lyre"
  | "languages/quill"
  | "languages/reading-stack"
  | "languages/syntax-tree"
  | "languages/theater-masks"
  | "coding/algorithms"
  | "coding/api-network"
  | "coding/cloud-deploy"
  | "coding/cpp"
  | "coding/cybersecurity"
  | "coding/data-structures"
  | "coding/debugging"
  | "coding/git-branch"
  | "coding/html-css"
  | "coding/javascript"
  | "coding/neural-network"
  | "coding/python"
  | "coding/recursion"
  | "coding/sql"
  | "coding/terminal-cli"
  | "coding/typescript"
  | "abstract/eclipse"
  | "abstract/ripples"
  | "abstract/spirograph"
  | "abstract/steps-up";

export type ArtworkMeta = Readonly<{
  id: BundledArtworkId;
  subject: string;
  title: string;
  primary: string;
}>;

/** Owner-approved Edra artworks bundled for native rendering (synced from web/src/lib/artwork). */
export const BUNDLED_ARTWORKS: readonly ArtworkMeta[] = [
  { id: "physics/ac-oscillator", subject: "physics", title: "AC Circuits and Resonance", primary: "#8b5cf6" },
  { id: "physics/atom", subject: "physics", title: "Atom", primary: "#14b8c4" },
  { id: "physics/black-hole", subject: "physics", title: "Accretion Disk", primary: "#f97316" },
  { id: "physics/electric-circuit", subject: "physics", title: "Electric Circuit", primary: "#eab308" },
  { id: "physics/gas-piston", subject: "physics", title: "Gas Laws", primary: "#ea580c" },
  { id: "physics/hydraulic-manometer", subject: "physics", title: "Fluid Pressure", primary: "#0284c7" },
  { id: "physics/induction-coil", subject: "physics", title: "Electromagnetic Induction", primary: "#0891b2" },
  { id: "physics/laser-cavity", subject: "physics", title: "Laser and Stimulated Emission", primary: "#ef4444" },
  { id: "physics/magnetic-field", subject: "physics", title: "Magnetic field", primary: "#e0457b" },
  { id: "physics/microchip-diode", subject: "physics", title: "Semiconductors and Electronics", primary: "#10b981" },
  { id: "physics/orbit", subject: "physics", title: "Circular motion", primary: "#2f9e62" },
  { id: "physics/pendulum", subject: "physics", title: "Pendulum swing", primary: "#f59e0b" },
  { id: "physics/photoelectric-photon", subject: "physics", title: "Photoelectric Effect", primary: "#06b6d4" },
  { id: "physics/prism", subject: "physics", title: "Light through a prism", primary: "#5b6cff" },
  { id: "physics/projectile", subject: "physics", title: "Projectile motion", primary: "#5cb82e" },
  { id: "physics/pulley-system", subject: "physics", title: "Compound Pulley", primary: "#0ea5e9" },
  { id: "physics/solar-turbine", subject: "physics", title: "Renewable Energy", primary: "#f59e0b" },
  { id: "physics/sound-waves", subject: "physics", title: "Sound waves", primary: "#3b9ae1" },
  { id: "physics/spectral-lines", subject: "physics", title: "Atomic Spectra", primary: "#ec4899" },
  { id: "physics/telescope", subject: "physics", title: "Refracting Telescope", primary: "#3b82f6" },
  { id: "physics/wave-interference", subject: "physics", title: "Wave Interference", primary: "#6366f1" },
  { id: "mathematics/bell-curve", subject: "mathematics", title: "Normal Distribution", primary: "#10b981" },
  { id: "mathematics/binomial-pascal", subject: "mathematics", title: "Combinatorics and Binomial", primary: "#059669" },
  { id: "mathematics/complex-plane", subject: "mathematics", title: "Complex Numbers", primary: "#9333ea" },
  { id: "mathematics/force-vectors", subject: "mathematics", title: "Statics and Force Vectors", primary: "#ea580c" },
  { id: "mathematics/integral-area", subject: "mathematics", title: "Integration and Area", primary: "#2563eb" },
  { id: "mathematics/isometric-blocks", subject: "mathematics", title: "Isometric blocks", primary: "#8b5cf6" },
  { id: "mathematics/log-exponential", subject: "mathematics", title: "Exponential and Logarithmic", primary: "#d97706" },
  { id: "mathematics/matrix-brackets", subject: "mathematics", title: "Matrices and Determinants", primary: "#0ea5e9" },
  { id: "mathematics/mobius-strip", subject: "mathematics", title: "Möbius Strip", primary: "#ec4899" },
  { id: "mathematics/momentum-collision", subject: "mathematics", title: "Dynamics and Momentum", primary: "#e11d48" },
  { id: "mathematics/parabola-roots", subject: "mathematics", title: "Quadratic Equations", primary: "#f43f5e" },
  { id: "mathematics/regression-scatter", subject: "mathematics", title: "Correlation and Regression", primary: "#14b8a6" },
  { id: "mathematics/similar-triangles", subject: "mathematics", title: "Geometry and Similarity", primary: "#16a34a" },
  { id: "mathematics/spatial-vectors", subject: "mathematics", title: "3D Solid Geometry", primary: "#0891b2" },
  { id: "mathematics/tangent-derivative", subject: "mathematics", title: "Limits and Differentiation", primary: "#6366f1" },
  { id: "mathematics/unit-circle", subject: "mathematics", title: "Unit circle", primary: "#3b82f6" },
  { id: "mathematics/venn-diagram", subject: "mathematics", title: "Venn Intersection", primary: "#14b8a6" },
  { id: "chemistry/analytical-balance", subject: "chemistry", title: "Analytical Balance", primary: "#eab308" },
  { id: "chemistry/benzene", subject: "chemistry", title: "Benzene ring", primary: "#a855f7" },
  { id: "chemistry/crystal-lattice", subject: "chemistry", title: "Crystal lattice", primary: "#2563eb" },
  { id: "chemistry/distillation", subject: "chemistry", title: "Distillation Coil", primary: "#10b981" },
  { id: "chemistry/equilibrium-arrows", subject: "chemistry", title: "Chemical Equilibrium", primary: "#14b8a6" },
  { id: "chemistry/flask", subject: "chemistry", title: "Erlenmeyer flask", primary: "#14b8a6" },
  { id: "chemistry/galvanic-cell", subject: "chemistry", title: "Electrochemistry", primary: "#0ea5e9" },
  { id: "chemistry/molecular-bond", subject: "chemistry", title: "Purine Molecule", primary: "#06b6d4" },
  { id: "chemistry/periodic-blocks", subject: "chemistry", title: "Periodic Table", primary: "#3b82f6" },
  { id: "chemistry/polymer-chain", subject: "chemistry", title: "Organic Chains and Polymers", primary: "#a855f7" },
  { id: "chemistry/test-tubes", subject: "chemistry", title: "Test tubes", primary: "#ea580c" },
  { id: "chemistry/titration", subject: "chemistry", title: "Titration Drop", primary: "#22c55e" },
  { id: "chemistry/transition-alloy", subject: "chemistry", title: "Transition Metals", primary: "#d97706" },
  { id: "biology/antibody-shield", subject: "biology", title: "Immunity and Defense", primary: "#2563eb" },
  { id: "biology/cell", subject: "biology", title: "Animal cell", primary: "#ec4899" },
  { id: "biology/cell-division", subject: "biology", title: "Reproduction and Cell Division", primary: "#06b6d4" },
  { id: "biology/double-helix", subject: "biology", title: "Double helix", primary: "#0ea5e9" },
  { id: "biology/ecosystem-cycle", subject: "biology", title: "Ecosystem and Sustainability", primary: "#16a34a" },
  { id: "biology/endocrine-feedback", subject: "biology", title: "Hormonal Coordination", primary: "#7c3aed" },
  { id: "biology/enzyme-substrate", subject: "biology", title: "Nutrition and Enzymes", primary: "#84cc16" },
  { id: "biology/human-heart", subject: "biology", title: "Circulatory System", primary: "#e11d48" },
  { id: "biology/kidney-nephron", subject: "biology", title: "Excretion and Filtration", primary: "#db2777" },
  { id: "biology/leaf", subject: "biology", title: "Leaf veins", primary: "#22c55e" },
  { id: "biology/microscope", subject: "biology", title: "Compound Microscope", primary: "#14b8a6" },
  { id: "biology/mitochondria", subject: "biology", title: "Cellular Respiration", primary: "#f97316" },
  { id: "biology/mushroom", subject: "biology", title: "Bioluminescent Fungi", primary: "#8b5cf6" },
  { id: "biology/neuron", subject: "biology", title: "Neuron", primary: "#6366f1" },
  { id: "biology/skeletal-joint", subject: "biology", title: "Support and Movement", primary: "#0d9488" },
  { id: "languages/ampersand", subject: "languages", title: "Ampersand Glyph", primary: "#6366f1" },
  { id: "languages/calligraphy-brush", subject: "languages", title: "Calligraphy Brush", primary: "#ef4444" },
  { id: "languages/conversation", subject: "languages", title: "Conversation", primary: "#06b6d4" },
  { id: "languages/letterform", subject: "languages", title: "Letterform A", primary: "#ef4444" },
  { id: "languages/manuscript-scroll", subject: "languages", title: "Manuscript Scroll", primary: "#10b981" },
  { id: "languages/open-book", subject: "languages", title: "Essay structure", primary: "#7c5cd6" },
  { id: "languages/poetic-lyre", subject: "languages", title: "Rhetoric and Poetry", primary: "#c026d3" },
  { id: "languages/quill", subject: "languages", title: "Quill and ink", primary: "#7c3aed" },
  { id: "languages/reading-stack", subject: "languages", title: "Reading stack", primary: "#d97706" },
  { id: "languages/syntax-tree", subject: "languages", title: "Grammar and Syntax", primary: "#0284c7" },
  { id: "languages/theater-masks", subject: "languages", title: "Drama and Storytelling", primary: "#f59e0b" },
  { id: "coding/algorithms", subject: "coding", title: "Algorithms and Flow", primary: "#8b5cf6" },
  { id: "coding/api-network", subject: "coding", title: "APIs and Networking", primary: "#0284c7" },
  { id: "coding/cloud-deploy", subject: "coding", title: "Cloud and DevOps", primary: "#0ea5e9" },
  { id: "coding/cpp", subject: "coding", title: "C++", primary: "#4f46e5" },
  { id: "coding/cybersecurity", subject: "coding", title: "Security and Encryption", primary: "#059669" },
  { id: "coding/data-structures", subject: "coding", title: "Arrays and Linked Lists", primary: "#d97706" },
  { id: "coding/debugging", subject: "coding", title: "Debugging and Testing", primary: "#ef4444" },
  { id: "coding/git-branch", subject: "coding", title: "Git and Version Control", primary: "#ec4899" },
  { id: "coding/html-css", subject: "coding", title: "HTML and CSS", primary: "#f97316" },
  { id: "coding/javascript", subject: "coding", title: "JavaScript", primary: "#eab308" },
  { id: "coding/neural-network", subject: "coding", title: "AI and Neural Networks", primary: "#6366f1" },
  { id: "coding/python", subject: "coding", title: "Python", primary: "#3b82f6" },
  { id: "coding/recursion", subject: "coding", title: "Recursion", primary: "#a855f7" },
  { id: "coding/sql", subject: "coding", title: "SQL and Databases", primary: "#0891b2" },
  { id: "coding/terminal-cli", subject: "coding", title: "Terminal and CLI", primary: "#14b8a6" },
  { id: "coding/typescript", subject: "coding", title: "TypeScript", primary: "#2563eb" },
  { id: "abstract/eclipse", subject: "abstract", title: "Solar Eclipse", primary: "#8b5cf6" },
  { id: "abstract/ripples", subject: "abstract", title: "Ripples", primary: "#4f86c6" },
  { id: "abstract/spirograph", subject: "abstract", title: "Spirograph", primary: "#c026d3" },
  { id: "abstract/steps-up", subject: "abstract", title: "Steps up", primary: "#16a34a" },
] as const;

export const ARTWORK_PRESET_COLORS = [
  { color: "#00a13d", label: "Green" },
  { color: "#2f6fe0", label: "Blue" },
  { color: "#7c4ddb", label: "Violet" },
  { color: "#d6336c", label: "Rose" },
  { color: "#e0661c", label: "Orange" },
] as const;

/** Canonical built-in fallback matching `FALLBACK_ARTWORK` in `web/src/lib/artwork/schema.ts`. */
export const FALLBACK_ARTWORK_ID: BundledArtworkId = "abstract/eclipse";

const byId = new Map<string, ArtworkMeta>(BUNDLED_ARTWORKS.map((item) => [item.id, item]));

export function findBundledArtwork(id: string | null | undefined): ArtworkMeta | null {
  const normalized = id?.trim().replaceAll("--", "/");
  return (normalized && byId.get(normalized)) || null;
}

export type ResolvedArtwork = Readonly<{
  id: BundledArtworkId;
  title: string;
  primary: string;
  palette: ArtworkPalette;
  isFallback: boolean;
}>;

/**
 * Resolves an artwork id + optional primary color override.
 * Unknown or missing ids fall back cleanly to `FALLBACK_ARTWORK_ID` (with optional custom color preserved).
 */
export function resolveArtwork(
  id: string | null | undefined,
  color?: string | null | undefined,
): ResolvedArtwork {
  const matched = findBundledArtwork(id);
  const meta = matched ?? byId.get(FALLBACK_ARTWORK_ID)!;
  const primary = normalizeHex(color) ?? (matched ? meta.primary : ARTWORK_PRESET_COLORS[0].color);
  return {
    id: meta.id,
    title: meta.title,
    primary,
    palette: artworkPalette(primary),
    isFallback: !matched,
  };
}

/**
 * The remote artwork URI to show, or `null` for the bundled fallback. Only URIs that failed to load are
 * skipped, so a later valid URI is always tried.
 */
export function remoteArtworkUri(imageUri: string | null | undefined, failed: ReadonlySet<string>): string | null {
  return imageUri && !failed.has(imageUri) ? imageUri : null;
}
