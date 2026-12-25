import { analyzeRound } from "./analysis";
import { parseReplayJSON } from "./replay";

// A file of its own (dist/pace.js), fetched only when the overview of a 40 LINES run is open: it brings the whole engine.

/** Plays the run through to see where it was slow. */
export const paceOf = async (raw: any) => (await analyzeRound(parseReplayJSON(raw), 0)).pace;
