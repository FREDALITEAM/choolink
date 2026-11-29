import type { NextRequest } from "next/server";
import { exchangeForSession } from "@/lib/api/session-exchange";

export function POST(req: NextRequest) {
  return exchangeForSession(req, "auth/verify-phone");
}
