/**
 * Prints a fresh VAPID key pair for Web Push. Run once per environment:   npm run push:keys
 * Put the two values in .env as VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (the private key is a secret, like JWT_ACCESS_SECRET).
 * Changing the keys later invalidates every existing device registration: users would have to enable notifications again.
 */
import { createECDH } from "crypto";

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
console.log("\nVAPID_PUBLIC_KEY=" + b64url(ecdh.getPublicKey()));
console.log("VAPID_PRIVATE_KEY=" + b64url(ecdh.getPrivateKey()));
console.log("\nAlso set PUSH_ENABLED=true and VAPID_SUBJECT=mailto:you@example.com (or SUPPORT_EMAIL).\n");
