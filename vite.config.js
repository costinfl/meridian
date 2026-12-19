import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const BASE = "/meridian/";

// OCR assets are self-hosted (reviewer decision): copied from node_modules into the build under ocr/, never
// committed, and only requested by the browser when a page is actually sent to OCR.
const OCR_ASSETS = {
  "ocr/worker.min.js": "node_modules/tesseract.js/dist/worker.min.js",
  "ocr/core/tesseract-core-lstm.wasm.js": "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js",
  "ocr/core/tesseract-core-simd-lstm.wasm.js": "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js": "node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "ocr/lang/ron.traineddata.gz": "node_modules/@tesseract.js-data/ron/4.0.0_best_int/ron.traineddata.gz",
  // the ONNX runtime of search by meaning (semantic search, 2026-12-18): served with the app, so the only
  // third-party download is the model itself, and only after the researcher asks for it
  "ort/ort-wasm-simd-threaded.mjs": "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
  "ort/ort-wasm-simd-threaded.wasm": "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
};

function ocrAssets() {
  const abs = (rel) => path.resolve(__dirname, rel);
  return {
    name: "meridian-ocr-assets",
    configureServer(server) {            // dev server: serve the files straight from node_modules
      server.middlewares.use((req, res, next) => {
        const key = (req.url ?? "").split("?")[0].replace(BASE, "");
        const file = OCR_ASSETS[key];
        if (!file) return next();
        res.setHeader("Content-Type", /\.m?js$/.test(key) ? "text/javascript" : key.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
        fs.createReadStream(abs(file)).pipe(res);
      });
    },
    generateBundle() {                   // production build: emit them into dist/ocr/
      for (const [fileName, file] of Object.entries(OCR_ASSETS)) this.emitFile({ type: "asset", fileName, source: fs.readFileSync(abs(file)) });
    },
  };
}

import { isLateReactUpdate } from "./src/tests/lateReactUpdate.js";

export default defineConfig({
  plugins: [react(), ocrAssets()],
  base: BASE,
  // workers are ES modules (they are created with { type: "module" }): the search worker loads the model code of
  // search by meaning as a lazy chunk, which the default iife format cannot do
  worker: { format: "es" },
  // the ONNX runtime without its wasm inlined as an asset: the app serves ort/ itself (see OCR_ASSETS)
  resolve: { alias: { "onnxruntime-web/webgpu": path.resolve(__dirname, "node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs") } },
  server: { open: true, port: 5173 },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/tests/setup.js"],
    // ignore only a React state update that lands after a test file's jsdom is gone (see src/tests/lateReactUpdate.js)
    onUnhandledError: (error) => (isLateReactUpdate(error) ? false : undefined),
  },
});
