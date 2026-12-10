import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

export function loadPixels(path) {
  const decoder = fileURLToPath(new URL("./read_pixels.py", import.meta.url));
  const bytes = execFileSync(process.env.PYTHON || "python3", [decoder, path], {maxBuffer: 12 * 1024 * 1024});
  return {width: bytes.readUInt32BE(0), height: bytes.readUInt32BE(4), grey: bytes.subarray(8)};
}
