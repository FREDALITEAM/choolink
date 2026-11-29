import "server-only";
import { z } from "@/lib/zod";

const schema = z.object({
  API_URL: z.url().transform((v) => v.replace(/\/+$/, "")),
  NEXT_PUBLIC_APP_URL: z.url().transform((v) => v.replace(/\/+$/, "")),
  NEXT_PUBLIC_SITE_URL: z.url().transform((v) => v.replace(/\/+$/, "")),
  NEXT_PUBLIC_APP_NAME: z.string().min(1),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Validated environment. Server-only: `API_URL` must never reach the browser. Throws a readable error on a bad setup. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse({
    API_URL: process.env.API_URL,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
  });
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment (see .env.example): ${problems}`);
  }
  cached = parsed.data;
  return cached;
}
