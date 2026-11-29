import { env } from "@/config/env";
import type { PushProvider } from "./pushProvider";
import { webPushProvider } from "./providers/webPushProvider";
import { consolePushProvider } from "./providers/consolePushProvider";

export interface PushStatus {
  /** True when push can be delivered right now. In-app notifications are written regardless; push is the delivery on top. */
  enabled: boolean;
  provider: string;
  /** Why push cannot be delivered, for operators. Never contains secrets. */
  reason?: "MISCONFIGURED";
  problems?: string[];
}

let warned = false;

/**
 * Push is REQUIRED on ChooLink: there is no on/off switch in the environment. What can still go wrong is configuration (missing VAPID
 * keys). Then the push rows are still queued and wait, every in-app notification is still written, the health endpoint and the admin
 * notification-health endpoint report the problem, and delivery starts as soon as the keys are set. In production the keys must be set.
 */
export const PushService = {
  status(): PushStatus {
    const provider = env.pushProvider;
    const problems: string[] = [];
    if (provider !== "webpush" && provider !== "console") problems.push("PUSH_PROVIDER must be webpush or console");
    if (provider === "webpush") {
      if (!env.vapidPublicKey) problems.push("VAPID_PUBLIC_KEY is not set");
      if (!env.vapidPrivateKey) problems.push("VAPID_PRIVATE_KEY is not set");
      if (!/^(mailto:.+@.+|https:\/\/.+)/i.test(env.vapidSubject)) problems.push("VAPID_SUBJECT (or SUPPORT_EMAIL) must be a mailto: address or an https URL");
    }
    if (provider === "console" && env.isProd) problems.push("PUSH_PROVIDER=console is not allowed in production");
    if (problems.length) {
      if (!warned) { warned = true; console.error(`[push] push cannot be delivered until this is fixed: ${problems.join("; ")} (run npm run push:keys)`); }
      return { enabled: false, provider, reason: "MISCONFIGURED", problems };
    }
    return { enabled: true, provider };
  },

  /** Can the dispatcher deliver now? Queuing never depends on this. */
  canDeliver(): boolean { return this.status().enabled; },

  /** The public VAPID key the browser needs for pushManager.subscribe({ applicationServerKey }). Not a secret. */
  publicKey(): string | null { return env.pushProvider === "webpush" && env.vapidPublicKey ? env.vapidPublicKey : null; },

  provider(): PushProvider { return env.pushProvider === "console" ? consolePushProvider : webPushProvider; },
};
