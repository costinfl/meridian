import { referenceOf } from "../../models/sources.js";
export const KIND_WORDS = { "parish-register": "Parish register", "civil-register": "Civil register", census: "Census", "newspaper-title": "Newspaper", "newspaper-issue": "Newspaper issue", book: "Book", "archival-document": "Archive document", image: "Picture", web: "Web page", other: "Other" };
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** One field of a source's words, to read. */
export const sayField = (field, v) => (field === "callNumber" ? referenceOf(v) : field === "kind" ? KIND_WORDS[v] ?? v : v) || "—";
