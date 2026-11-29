"use client";

import { useSearchParams } from "next/navigation";
import { PaymentResultView } from "./PaymentResultView";

/** Paystack returns with ?reference= (and ?trxref=, the same value). */
export function PaymentResultFromQuery() {
  const params = useSearchParams();
  return <PaymentResultView reference={params.get("reference") ?? params.get("trxref")} />;
}
