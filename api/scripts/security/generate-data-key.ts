import { randomBytes } from "node:crypto";
console.log("Paste this line into .env (keep it secret, and never change it once data is stored):\n");
console.log(`DATA_ENCRYPTION_KEY=${randomBytes(32).toString("base64")}`);
