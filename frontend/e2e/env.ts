import { readFileSync } from "node:fs";
import path from "node:path";

/** Reads KEY=value lines from the backend's .env when the variable is not set (local runs only). */
function fromBackendEnv(key: string): string | undefined {
  try {
    const file = readFileSync(
      path.resolve(process.cwd(), process.env.E2E_BACKEND_DIR ?? "../api", ".env"),
      "utf8",
    );
    const line = file.split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
    return line?.slice(key.length + 1).replace(/^["']|["']$/g, "");
  } catch {
    return undefined;
  }
}

const need = (key: string, fallback?: string) => {
  const value = process.env[key] ?? fallback;
  if (!value)
    throw new Error(`Set ${key} for the end-to-end tests (see README.md, "End-to-end tests").`);
  return value;
};

export const env = {
  baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3001",
  apiURL: process.env.E2E_API_URL ?? "http://localhost:3000/api/v1",
  /** Test database of the local backend: OTPs and the payment stand-in are read and written here. Never production. */
  databaseUrl: () => need("E2E_DATABASE_URL", fromBackendEnv("DATABASE_URL")),
  /** A vendor that sells (VERIFIED, payout ACTIVE) with at least one available meal, and its owner's login. */
  vendorPhone: () => need("E2E_VENDOR_PHONE"),
  vendorPassword: () => need("E2E_VENDOR_PASSWORD"),
  /** An existing customer who places orders. */
  customerPhone: () => need("E2E_CUSTOMER_PHONE"),
  customerPassword: () => need("E2E_CUSTOMER_PASSWORD"),
  /** An administrator who can approve vendors (VENDORS_MANAGE), and a SUPPORT-only administrator. */
  adminEmail: () => need("E2E_ADMIN_EMAIL"),
  adminPassword: () => need("E2E_ADMIN_PASSWORD"),
  supportEmail: () => need("E2E_SUPPORT_EMAIL"),
  supportPassword: () => need("E2E_SUPPORT_PASSWORD"),
  /** Set to 1 when the backend can reach Paystack (test keys): the self-pay checkout test then runs for real. */
  paystack: process.env.E2E_PAYSTACK === "1",
};
