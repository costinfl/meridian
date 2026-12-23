import React from "react";
import { C } from "../../theme.js";
import { initialsOf } from "../../tree/names.js";

/** Somebody's portrait in a ring like on the tree; their initials without one. */
export default function Portrait({ name, picture = null, size = 128 }) {
  const ring = { width: size, height: size, borderRadius: "50%", boxSizing: "border-box", border: `${Math.max(2, size * 0.035)}px solid ${C.rel[2]}`, boxShadow: `inset 0 0 0 ${Math.max(1, size * 0.02)}px ${C.paperHi}`, background: C.paperHi, flexShrink: 0 };
  return picture
    ? <img src={picture.url} alt={`Portrait of ${name}`} data-testid="portrait" style={{ ...ring, objectFit: "cover", padding: Math.max(1, size * 0.02) }} />
    : <div aria-hidden="true" data-testid="initials" style={{ ...ring, display: "grid", placeItems: "center", font: `600 ${Math.round(size * 0.36)}px Fraunces, Georgia, serif`, color: C.ink }}>{initialsOf(name)}</div>;
}
