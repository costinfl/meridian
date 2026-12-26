import { configure } from "@testing-library/react";
import "@testing-library/jest-dom";
// findBy… and waitFor wait up to 4 s, not 1: converting legacy facts takes 0.4 s, but 1.2 to 1.5 s on a busy machine
// (measured 2026-12-26, when it failed in CI). They still return as soon as the thing is there.
configure({ asyncUtilTimeout: 4000 });
