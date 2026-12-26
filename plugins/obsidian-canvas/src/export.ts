import type { Exporter } from "../../../src/plugin-api.ts";
import { canvasOf } from "./canvas.ts";

const run: Exporter = ({ board }) => ({ files: [{ name: `${board.name}.canvas`, text: canvasOf(board) }] });
export default run;
