/**
 * Who the payer is treating, so the Paystack return page can say "Thank you! Ama's meal is paid for." The return page only gets
 * the payment reference back, and the API answer for it carries no names.
 */
const KEY = "cl_paying_for";

export type PayingFor = {
  reference: string;
  name: string | null;
  kind: "PAY_FOR_ME" | "COMMUNITY";
};

export function rememberPayingFor(value: PayingFor) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Without storage the return page uses its general thank-you.
  }
}

export function readPayingFor(reference: string): PayingFor | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as PayingFor | null;
    return value && value.reference === reference ? value : null;
  } catch {
    return null;
  }
}
