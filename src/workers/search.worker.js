// Search worker (Phase 7): builds, updates and queries the search index off the main thread, and runs the model
// of search by meaning when the researcher turned it on.
// Messages: { id, op, args } -> { id, progress } (zero or more) then { id, ok, result | error }.
// The worker opens the same IndexedDB database.
import { storage } from "../storage/StorageService.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import { createSearchService, runOp } from "../search/service.js";
import { loadEmbedder } from "./embedder.js";

const service = createSearchService(createEvidenceLibrary(storage), { loadEmbedder });
self.onmessage = async (e) => {
  const { id, op, args } = e.data ?? {};
  try { self.postMessage({ id, ok: true, result: await runOp(service, op, args, { onProgress: (progress) => self.postMessage({ id, progress }) }) }); }
  catch (err) { self.postMessage({ id, ok: false, error: String(err?.message ?? err) }); }
};
