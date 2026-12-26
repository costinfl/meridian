import { useEffect, useMemo, useState } from "react";
import { portraitOf, squareOf } from "../models/portrait.js";

const SIZE = 384;
const made = new Map();   // key → { canvas, url }: the pictures cut lately, the oldest let go
const KEEP = 400;

/** A picture's file as an image, turned the way the camera says; throws when the browser cannot show it. */
export async function readPicture(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("This browser cannot show this picture. Save it as JPEG or PNG and try again.")); img.src = url; });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("This picture has no size of its own. Save it as JPEG or PNG and try again.");
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 0); }
}

/** The square around the frame, as a small picture. */
export function cutPortrait(img, frame, size = SIZE) {
  const { left, top, side } = squareOf(frame, img.naturalWidth, img.naturalHeight), n = Math.max(1, Math.min(size, Math.round(side)));
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = n;
  const g = canvas.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(img, left, top, side, side, 0, 0, n, n);
  return { canvas, url: canvas.toDataURL("image/jpeg", 0.9) };
}

/** A portrait for a file to share: only the square around its frame, as a JPEG ({ bytes, mimeType }), or null. */
export async function exportPortrait({ storage, source, frame }) {
  const blob = await storage.loadBlob(source.blobKey);
  if (!blob) return null;
  const { canvas } = cutPortrait(await readPicture(blob), frame, 1000), out = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.9));
  return out ? { bytes: new Uint8Array(await out.arrayBuffer()), mimeType: "image/jpeg" } : null;
}

const keyOf = ({ source, frame }) => JSON.stringify([source.blobKey, frame.x, frame.y, frame.r]);

/**
 * The portraits of these people, cut to size: Map(personId → { canvas, url }). Nobody without a portrait, or whose
 * file is missing or cannot be read, is in it: initials are shown. A picture of several people is read once.
 */
export function usePortraits({ people, sources, storage }) {
  const [tick, setTick] = useState(0);
  const wanted = useMemo(() => people.filter(Boolean).map((p) => ({ id: p.id, of: portraitOf(sources, p) })).filter((x) => x.of).map((x) => ({ ...x, key: keyOf(x.of) })), [people, sources]);
  const all = wanted.map((w) => w.key).join("|");
  useEffect(() => {
    let live = true;
    (async () => {
      const files = new Map();
      for (const w of wanted) if (!made.has(w.key)) files.set(w.of.source.blobKey, [...(files.get(w.of.source.blobKey) ?? []), w]);
      for (const [blobKey, list] of files) {
        try {
          const blob = await storage.loadBlob(blobKey);
          if (!live) return;
          if (!blob) continue;
          const img = await readPicture(blob);
          for (const w of list) made.set(w.key, cutPortrait(img, w.of.frame));
          while (made.size > KEEP) made.delete(made.keys().next().value);
          if (live) setTick((t) => t + 1);
        } catch (e) { console.warn("Meridian: a portrait could not be shown", e?.message); }
      }
    })();
    return () => { live = false; };
  }, [all, storage]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => new Map(wanted.filter((w) => made.has(w.key)).map((w) => [w.id, made.get(w.key)])), [all, tick, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
}
