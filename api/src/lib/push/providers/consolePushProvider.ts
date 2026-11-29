import { PushSendError, type PushMessage, type PushProvider, type PushTarget } from "../pushProvider";

/** Development provider: prints the notification instead of sending it. Refused in production. */
export const consolePushProvider: PushProvider = {
  name: "console",
  async send(target: PushTarget, message: PushMessage) {
    if (process.env.NODE_ENV === "production") throw new PushSendError("The console push provider is not allowed in production", "REJECTED");
    let shown = message.payload;
    try { const p = JSON.parse(message.payload) as { title?: string; body?: string; url?: string }; shown = `${p.title}\n${p.body}\n→ ${p.url ?? ""}`; } catch { /* print raw */ }
    console.log(`\n──────── [ConsolePushProvider] push not actually sent ────────\nDevice: …${target.endpoint.slice(-24)}  (urgency ${message.urgency}, ttl ${message.ttlSeconds}s${message.topic ? `, topic ${message.topic}` : ""})\n${shown}\n──────────────────────────────────────────────────────────\n`);
  },
};
