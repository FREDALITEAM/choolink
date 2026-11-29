import { z } from "zod";

// Zod 4 probes `new Function` to compile faster validators. The CSP (next.config.ts) forbids eval, so the probe would
// log a violation in every browser; jitless skips it and validates the same way without compiling.
z.config({ jitless: true });

export { z };
