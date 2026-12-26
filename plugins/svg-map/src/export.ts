import type { Exporter } from "../../../src/plugin-api.ts";
import { mapOf } from "./map.ts";

const run: Exporter = ({ board }) => ({ files: [{ name: `${board.name}.svg`, text: mapOf(board) }] });
export default run;
