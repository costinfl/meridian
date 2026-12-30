// Evidence layer (Layers 1-3, places, names, dates). Layers 1-2 implemented in Phase 2.
// Rule I5: nothing under src/evidence may import conclusions, UI, hooks or models.
import { createRepositoryStore } from "./repositories/repositoryStore.js";
import { createSourceStore } from "./repositories/sourceStore.js";
import { createCopyStore } from "./repositories/copyStore.js";
import { createPageStore } from "./repositories/pageStore.js";
import { createRunStore } from "./repositories/runStore.js";
import { createTextLayerStore } from "./repositories/textLayerStore.js";
import { createPlaceStore } from "./repositories/placeStore.js";
import { createRecordStore } from "./repositories/recordStore.js";
import { createNameVariantStore } from "./repositories/nameVariantStore.js";
import { createAssertionStore } from "./repositories/assertionStore.js";
import { createPersonaView } from "./repositories/personaView.js";
import { createStaleEvidence } from "./repositories/staleEvidence.js";
import { createEvidenceBundle } from "./repositories/evidenceBundle.js";
import { createPageCacheStore } from "./repositories/pageCacheStore.js";
import { createSearchIndexStore } from "./repositories/searchIndexStore.js";
import { createEmbeddingStore } from "./repositories/embeddingStore.js";

export { EvidenceError } from "./domain/errors.js";
export { normalizedBox, boxFromPixels, WHOLE_PAGE_BOX, rotatePoint, unrotatePoint, rotateBox, unrotateBox, rotatedSize, boxContains, followBox, unionBox } from "./domain/box.js";
export { followJoined } from "./domain/joined.js";
export { sha256Hex } from "./domain/hash.js";
export { latestRegion, regionResolver } from "./domain/regionVersions.js";
export { markOf, newerThan, STAMPED } from "./domain/snapshotMark.js";
export { SOURCE_KINDS } from "./repositories/sourceStore.js";
export { REPOSITORY_KINDS } from "./repositories/repositoryStore.js";
export { PROCESSORS } from "./repositories/runStore.js";
export { RECORD_KINDS, ROLES } from "./repositories/recordStore.js";
export { VALUE_PROPERTIES, RELATION_PROPERTIES, STATUSES } from "./repositories/assertionStore.js";
export { fuzzyDate, fuzzyDateFromIso, fromStatedAge, overlaps, fromJdn } from "./domain/fuzzyDate.js";
export { normalizeText, searchKey, dmCodesOfName, editDistance } from "./domain/normalize.js";
export { validateExtraction, toEvidence, SCHEMA_VERSION, EXTRACTION_SCHEMA, defaultCalendar } from "./contract/contract.js";
export { readAnswer, askAgain, FINDINGS_FORMAT } from "./contract/findings.js";
export { writeRecords, boxInParent } from "./contract/writeRecords.js";
export { buildManualRecord, saveManualRecord, suggestRelations, RELATION_RULES } from "./contract/manualEntry.js";
export { recordsOfPage, currentRegionsOf, withdrawnOfPage, duplicatesOnPage } from "./contract/pageRecords.js";
export { correctAssertion, normalizedCorrection, proposalsByPage, recordsToReview, orderForReview, PROPOSER_LABELS, proposerLabel } from "./contract/review.js";

/** The evidence library bound to a storage service (StorageService or an IndexedDBAdapter). */
export function createEvidenceLibrary(storage) {
  return {
    repositories: createRepositoryStore(storage),
    sources: createSourceStore(storage),
    copies: createCopyStore(storage),
    pages: createPageStore(storage),
    runs: createRunStore(storage),
    textLayers: createTextLayerStore(storage),
    places: createPlaceStore(storage),
    records: createRecordStore(storage),
    nameVariants: createNameVariantStore(storage),
    assertions: createAssertionStore(storage),
    personaView: createPersonaView(storage),
    ...createStaleEvidence(storage),
    bundle: createEvidenceBundle(storage),
    pageCache: createPageCacheStore(storage),
    searchIndex: createSearchIndexStore(storage),
    embeddings: createEmbeddingStore(storage),
  };
}
export { convertDate, likelyCalendar, bothCalendars, otherCalendarNote, formatDay, CIVIL_SWITCH, CHURCH_SWITCH } from "./domain/calendar.js";
export { PLACE_PROPERTIES, isPlaceProperty, linkedPlaceId, placeNameCore } from "./domain/placeLink.js";
export { PLACE_KINDS, HIERARCHIES } from "./repositories/placeStore.js";
export { toLatin, hasOldScript, LETTERS } from "./domain/transliterate.js";
export { alignWords, mapWords, doubtfulSpans, DOUBTFUL, VERY_DOUBTFUL } from "./domain/doubtful.js";
export { refreshKeys, KEY_VERSION } from "./maintenance.js";
export { WITHDRAWAL_PROPERTY, HIDDEN_PROPERTIES, withdrawalMarks, withdrawnRecordIds, isWithdrawn, markWithdrawn, markRestored, withoutWithdrawn, withdrawalOf, WITHDRAWAL_REASONS } from "./withdrawal.js";
export { ANNOTATION_LABEL, isAnnotationRegion, NOTE_PROPERTIES, recordLabel, suggestEntries, suggestSubject, noteLinks, noteSubjects, linkNote, unlinkNote } from "./notes.js";
export { snapshotReader } from "./snapshotReader.js";
export { snapshotTokenOf } from "./repositories/searchIndexStore.js";
export { SCAN_PROPERTY, scanLinks, linkIndexEntry, unlinkIndexEntry } from "./indexScans.js";
