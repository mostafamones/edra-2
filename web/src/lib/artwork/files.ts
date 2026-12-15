// The artwork SVGs as raw text, in their own chunk so only pages that show artwork load them.
export const ARTWORK_FILES = import.meta.glob<string>("./svg/*/*.svg", { query: "?raw", import: "default", eager: true });
