// src/types.ts

/** Generic envelope every Paystack API response is wrapped in. */
export interface PaystackResponse<T> {
  status: boolean;
  message: string;
  data: T;
  meta?: Record<string, unknown>;
}

export interface InitializeTransactionInput {
  /** Amount in the SMALLEST currency unit (e.g. kobo for NGN, pesewas for GHS). Never pass "10.00" — pass 1000. */
  amount: number;
  email: string;
  currency?: string; // e.g. "NGN", "GHS", "USD"
  reference?: string; // if omitted, Paystack generates one
  callback_url?: string;
  channels?: PaystackChannel[];
  metadata?: Record<string, unknown>;
  /** Vendor subaccount code (ACCT_xxx). The payment is split: the subaccount gets amount - transaction_charge. */
  subaccount?: string;
  split_code?: string;
  /** Flat amount (subunits) that stays with the MAIN account when `subaccount` is set: ChooLink's commission (+ any recovery). */
  transaction_charge?: number;
  /** Who pays Paystack's fee on a split: "account" (main account, i.e. ChooLink) or "subaccount" (the vendor). */
  bearer?: "account" | "subaccount";
}

export interface CreateSubaccountInput {
  business_name: string;
  /** Bank code from GET /bank (for Ghana Mobile Money: the wallet provider code from GET /bank?currency=GHS&type=mobile_money). */
  settlement_bank: string;
  account_number: string;
  /** Default share of every transaction kept by the main account. ChooLink overrides it per transaction with transaction_charge. */
  percentage_charge: number;
  description?: string;
  primary_contact_name?: string;
  primary_contact_phone?: string;
  primary_contact_email?: string;
  metadata?: Record<string, unknown>;
}

export interface SubaccountData {
  id: number;
  subaccount_code: string;
  business_name: string;
  settlement_bank: string;
  account_number: string;
  account_name?: string | null;
  percentage_charge: number;
  is_verified?: boolean;
  active?: boolean;
  [key: string]: unknown;
}

export interface BankData {
  id: number;
  name: string;
  code: string;
  type: string;
  currency: string;
  active: boolean;
  [key: string]: unknown;
}

export interface CreateRefundInput {
  /** Transaction reference or id. */
  transaction: string;
  /** Subunits. Omit to refund the full amount. */
  amount?: number;
  currency?: string;
  customer_note?: string;
  merchant_note?: string;
}

export type PaystackRefundStatus = "pending" | "processing" | "processed" | "failed" | "needs-attention" | string;

export interface RefundData {
  id: number;
  status: PaystackRefundStatus;
  amount: number;
  currency: string;
  transaction?: { id?: number; reference?: string; [key: string]: unknown } | number | string;
  refunded_at?: string | null;
  [key: string]: unknown;
}

export type PaystackChannel =
  | "card"
  | "bank"
  | "ussd"
  | "qr"
  | "mobile_money"
  | "bank_transfer"
  | "eft";

export interface InitializeTransactionData {
  authorization_url: string;
  access_code: string;
  reference: string;
}

export type PaystackTransactionStatus =
  | "success"
  | "failed"
  | "abandoned"
  | "pending"
  | "reversed";

export interface VerifyTransactionData {
  id: number;
  domain: string;
  status: PaystackTransactionStatus;
  reference: string;
  amount: number; // smallest currency unit
  currency: string;
  paid_at: string | null;
  created_at: string;
  channel: string;
  ip_address: string | null;
  metadata: Record<string, unknown> | null;
  fees: number | null;
  customer: {
    id: number;
    email: string;
    customer_code: string;
    phone: string | null;
  };
  authorization?: {
    authorization_code: string;
    bin: string;
    last4: string;
    exp_month: string;
    exp_year: string;
    channel: string;
    bank: string;
    reusable: boolean;
    signature: string;
  };
  [key: string]: unknown; // Paystack's payload has many more fields than we type explicitly
}

/** Shape of the JSON body Paystack POSTs to your webhook URL. */
export interface PaystackWebhookEvent<T = VerifyTransactionData> {
  event: string; // e.g. "charge.success", "transfer.success"
  data: T;
}

export interface PaystackClientOptions {
  /** Your Paystack secret key (sk_test_... or sk_live_...). NEVER expose this client-side. */
  secretKey: string;
  /** Override the base API URL. Defaults to https://api.paystack.co */
  baseUrl?: string;
  /** Fetch timeout in ms. Defaults to 15000. */
  timeoutMs?: number;
}

/** Thrown for any non-2xx response or network-level failure talking to Paystack. */
export class PaystackApiError extends Error {
  readonly statusCode: number | null;
  readonly responseBody: unknown;

  constructor(message: string, statusCode: number | null, responseBody?: unknown) {
    super(message);
    this.name = "PaystackApiError";
    this.statusCode = statusCode;
    this.responseBody = responseBody;
  }
}

/** Thrown when a webhook payload's signature doesn't match — treat as a potential forgery, never trust the payload. */
export class PaystackSignatureError extends Error {
  constructor(message = "Invalid Paystack webhook signature") {
    super(message);
    this.name = "PaystackSignatureError";
  }
}
