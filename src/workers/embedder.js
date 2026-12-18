// The model of search by meaning (semantic search, 2026-12-18). Loaded only when the researcher asked for it
// (Search → Search by meaning…): Transformers.js is a lazy chunk, the ONNX runtime is served with the app (ort/),
// and the model files are downloaded once from Hugging Face and kept in the browser's cache ("transformers-cache").
// Nothing else leaves the browser: texts and queries are embedded here.
//
// Snowflake arctic-embed-m-v2.0 (quantized, multilingual, 768 dimensions): on the Romanian test set it ranked the
// right passage first 16 times in 22 and separated right from wrong far better than multilingual-e5-small, e5-base,
// MiniLM or EmbeddingGemma (reviewer's choice, 2026-12-18). Queries take the "query: " prefix, passages none;
// CLS pooling, unit length.

export const MEANING_MODEL = "Snowflake/snowflake-arctic-embed-m-v2.0";
export const MEANING_MODEL_MB = 330;   // what the download says
export const MEANING_MODEL_HOST = "huggingface.co";
const CACHES = ["transformers-cache", "experimental_transformers-hash-cache"];

const base = () => (import.meta.env?.BASE_URL ?? "/");
const here = (path) => new URL(base() + path, self.location?.origin ?? "http://localhost").href;

export async function loadEmbedder({ onProgress } = {}) {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.allowLocalModels = false;
  env.backends.onnx.wasm.wasmPaths = { mjs: here("ort/ort-wasm-simd-threaded.mjs"), wasm: here("ort/ort-wasm-simd-threaded.wasm") };
  const extract = await pipeline("feature-extraction", MEANING_MODEL, {
    dtype: "q8", device: "wasm",
    progress_callback: (e) => { if (e.status === "progress_total") onProgress?.({ loaded: e.loaded, total: e.total }); },
  });
  let queue = Promise.resolve();
  const embed = (texts, kind) => {
    const run = queue.then(async () => {
      const out = await extract(texts.map((t) => (kind === "query" ? `query: ${t}` : t)), { pooling: "cls", normalize: true });
      return out.tolist().map((v) => Float32Array.from(v));
    });
    queue = run.catch(() => {});
    return run;
  };
  return {
    model: MEANING_MODEL,
    embed,
    async forget() {
      try { await extract.dispose?.(); } catch { /* already gone */ }
      if (typeof caches !== "undefined") for (const c of CACHES) await caches.delete(c).catch(() => {});
    },
  };
}
