import { describe, it, expect } from "vitest";
import { isLateReactUpdate } from "./lateReactUpdate.js";

// the stack Vitest reported on CI (PR #24, first run), as it appeared in the log
const CI_STACK = `ReferenceError: window is not defined
    at getCurrentEventPriority (node_modules/react-dom/cjs/react-dom.development.js:10993:22)
    at requestUpdateLane (node_modules/react-dom/cjs/react-dom.development.js:25495:19)
    at dispatchSetState (node_modules/react-dom/cjs/react-dom.development.js:16648:14)
    at refresh (src/components/evidence/SearchSection.jsx:78:17)`;
const err = (name, message, stack) => ({ name, message, stack });

describe("the unhandled error ignored by Vitest (deploy failures of PR #21 and #22)", () => {
  it("recognises a React state update after jsdom is torn down", () => {
    expect(isLateReactUpdate(err("ReferenceError", "window is not defined", CI_STACK))).toBe(true);
    const real = new ReferenceError("window is not defined");
    real.stack = CI_STACK;
    expect(isLateReactUpdate(real)).toBe(true);
  });

  it("leaves every other error alone", () => {
    expect(isLateReactUpdate(err("TypeError", "window is not defined", CI_STACK))).toBe(false);
    expect(isLateReactUpdate(err("ReferenceError", "document is not defined", CI_STACK))).toBe(false);
    expect(isLateReactUpdate(err("ReferenceError", "window is not defined", "at myCode (src/App.jsx:1:1)"))).toBe(false);   // our own code
    expect(isLateReactUpdate(err("ReferenceError", "window is not defined", "at render (node_modules/react-dom/x.js:1:1)"))).toBe(false); // not a state update
    expect(isLateReactUpdate(null)).toBe(false);
    expect(isLateReactUpdate(new Error("boom"))).toBe(false);
  });
});
