import * as esbuild from "esbuild-wasm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

await esbuild.build({
  entryPoints: [path.join(__dirname, "snowlit-editor.js")],
  outfile: path.join(__dirname, "..", "..", "static", "vendor", "snowlit-editor.bundle.js"),
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2020"],
  legalComments: "none",
});

console.log("Built static/vendor/snowlit-editor.bundle.js");
