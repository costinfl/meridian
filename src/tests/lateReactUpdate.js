// A component that loads data (IndexedDB, a worker) may finish after its test file has ended. Its React state
// update then runs after Vitest has torn down jsdom and throws "window is not defined" in react-dom. Every test of
// the file has already passed and been reported, but the unhandled rejection failed CI at random (the deploys of
// PR #21 and #22, and the first run of PR #24). Only that error is recognised here; Vitest still fails the run on
// every other unhandled error (vite.config.js, test.onUnhandledError).
export function isLateReactUpdate(error) {
  const stack = String(error?.stack ?? "");
  return error?.name === "ReferenceError" && /window is not defined/.test(String(error?.message ?? ""))
    && /react-dom/.test(stack) && /\b(dispatchSetState|dispatchReducerAction)\b/.test(stack);
}
