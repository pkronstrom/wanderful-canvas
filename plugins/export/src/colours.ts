import type { BoardColour } from "../../../src/plugin-api.ts";

/** The colours of notes and frames, as strong as Wanderful has them. */
export const STRONG: Record<BoardColour, string> = { yellow: "#e0a800", red: "#e0574a", green: "#3f9d63", blue: "#3d86d6", violet: "#8a68cf", grey: "#7d8786" };
/** Obsidian has numbers for some, which follow its theme. */
export const OBSIDIAN: Record<BoardColour, string> = { ...STRONG, red: "1", yellow: "3", green: "4", violet: "6" };
/** On white, light enough for words. */
export const LIGHT: Record<BoardColour, string> = { yellow: "#f9ebc2", red: "#f8dad7", green: "#d3e9db", blue: "#d4e4f6", violet: "#e5def4", grey: "#e1e4e4" };
