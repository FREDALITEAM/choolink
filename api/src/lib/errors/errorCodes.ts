/**
 * Registry of every error code the API can return. Each entry is { code, label }.
 * Clients should switch on `code` (stable) rather than on `message` (human text).
 *
 * Numbering:  0xxx general · 02xx auth · 03xx account · 04xx vendor · 05xx menu/marketplace · 06xx orders ·
 *             07xx Pay for Me / community · 08xx notifications · 09xx files · 10xx payments & refunds · 9xxx fallback
 */
export const ErrorCodes = {
  // ── General / request ────────────────────────────────────────
  VALIDATION_FAILED:             { code: "CHL_E0003", label: "VALIDATION_FAILED" },
  INVALID_INPUT:                 { code: "CHL_E0002", label: "INVALID_INPUT" },
  EMPTY_REQUEST:                 { code: "CHL_E0004", label: "EMPTY_REQUEST" },
  ID_REQUIRED:                   { code: "CHL_E0005", label: "ID_REQUIRED" },
  PAYLOAD_TOO_LARGE:             { code: "CHL_E0006", label: "PAYLOAD_TOO_LARGE" },
  RESOURCE_NOT_FOUND:            { code: "CHL_E0007", label: "RESOURCE_NOT_FOUND" },
  RECORD_ALREADY_EXISTS:         { code: "CHL_E0009", label: "RECORD_ALREADY_EXISTS" },
  DATABASE_ERROR:                { code: "CHL_E0011", label: "DATABASE_ERROR" },
  INTEGRITY_CONSTRAINT_VIOLATION:{ code: "CHL_E0012", label: "INTEGRITY_CONSTRAINT_VIOLATION" },
  CONCURRENT_MODIFICATION:       { code: "CHL_E0013", label: "CONCURRENT_MODIFICATION" },
  PRECONDITION_FAILED:           { code: "CHL_E0014", label: "PRECONDITION_FAILED" },
  INVALID_STATE:                 { code: "CHL_E0015", label: "INVALID_STATE" },
  SERVICE_UNAVAILABLE:           { code: "CHL_E0017", label: "SERVICE_UNAVAILABLE" },
  UNSUPPORTED_MEDIA_TYPE:        { code: "CHL_E0018", label: "UNSUPPORTED_MEDIA_TYPE" },
  RATE_LIMIT_EXCEEDED:           { code: "CHL_E0019", label: "RATE_LIMIT_EXCEEDED" },
  CONFIGURATION_ERROR:           { code: "CHL_E0020", label: "CONFIGURATION_ERROR" },
  DEPENDENCY_EXISTS:             { code: "CHL_E0021", label: "DEPENDENCY_EXISTS" },

  // ── Auth ─────────────────────────────────────────────────────
  UNAUTHORIZED_ACCESS:           { code: "CHL_E0200", label: "UNAUTHORIZED_ACCESS" },
  PERMISSION_DENIED:             { code: "CHL_E0201", label: "PERMISSION_DENIED" },
  INVALID_CREDENTIALS:           { code: "CHL_E0202", label: "INVALID_CREDENTIALS" },
  SESSION_EXPIRED:               { code: "CHL_E0203", label: "SESSION_EXPIRED" },
  INVALID_TOKEN:                 { code: "CHL_E0204", label: "INVALID_TOKEN" },
  TOKEN_EXPIRED:                 { code: "CHL_E0205", label: "TOKEN_EXPIRED" },
  WEAK_PASSWORD:                 { code: "CHL_E0207", label: "WEAK_PASSWORD" },
  PHONE_NOT_VERIFIED:            { code: "CHL_E0210", label: "PHONE_NOT_VERIFIED" },
  INVALID_CODE:                  { code: "CHL_E0211", label: "INVALID_CODE" },
  CODE_RESEND_TOO_SOON:          { code: "CHL_E0212", label: "CODE_RESEND_TOO_SOON" },

  // ── Account ──────────────────────────────────────────────────
  ACCOUNT_INACTIVE:              { code: "CHL_E0301", label: "ACCOUNT_INACTIVE" },
  PHONE_TAKEN:                   { code: "CHL_E0302", label: "PHONE_TAKEN" },
  EMAIL_TAKEN:                   { code: "CHL_E0303", label: "EMAIL_TAKEN" },
  LAST_ADMIN_PROTECTED:          { code: "CHL_E0308", label: "LAST_ADMIN_PROTECTED" },
  ROLE_ASSIGNMENT_INVALID:       { code: "CHL_E0309", label: "ROLE_ASSIGNMENT_INVALID" },

  // ── Vendor ───────────────────────────────────────────────────
  VENDOR_NOT_VERIFIED:           { code: "CHL_E0401", label: "VENDOR_NOT_VERIFIED" },
  VENDOR_SUSPENDED:              { code: "CHL_E0402", label: "VENDOR_SUSPENDED" },
  VENDOR_CONTEXT_REQUIRED:       { code: "CHL_E0403", label: "VENDOR_CONTEXT_REQUIRED" },
  VENDOR_APPLICATION_EXISTS:     { code: "CHL_E0404", label: "VENDOR_APPLICATION_EXISTS" },
  VENDOR_PAYOUT_NOT_READY:       { code: "CHL_E0405", label: "VENDOR_PAYOUT_NOT_READY" },
  VENDOR_OWNER_REQUIRED:         { code: "CHL_E0406", label: "VENDOR_OWNER_REQUIRED" },
  REFUND_POLICY_NOT_ACCEPTED:    { code: "CHL_E0407", label: "REFUND_POLICY_NOT_ACCEPTED" },
  POLICY_VERSION_OUTDATED:       { code: "CHL_E0408", label: "POLICY_VERSION_OUTDATED" },

  // ── Menu / marketplace ───────────────────────────────────────
  STORE_CLOSED:                  { code: "CHL_E0501", label: "STORE_CLOSED" },
  MEAL_UNAVAILABLE:              { code: "CHL_E0502", label: "MEAL_UNAVAILABLE" },
  EXTRA_UNAVAILABLE:             { code: "CHL_E0503", label: "EXTRA_UNAVAILABLE" },
  FULFILMENT_UNAVAILABLE:        { code: "CHL_E0504", label: "FULFILMENT_UNAVAILABLE" },
  MIXED_VENDOR_CART:             { code: "CHL_E0505", label: "MIXED_VENDOR_CART" },
  IMAGE_LIMIT_REACHED:           { code: "CHL_E0506", label: "IMAGE_LIMIT_REACHED" },
  VENDOR_USES_LOGO:              { code: "CHL_E0507", label: "VENDOR_USES_LOGO" },

  // ── Orders ───────────────────────────────────────────────────
  ORDER_INVALID_STATUS:          { code: "CHL_E0601", label: "ORDER_INVALID_STATUS" },
  HANDOVER_CODE_INVALID:         { code: "CHL_E0602", label: "HANDOVER_CODE_INVALID" },
  HANDOVER_LOCKED:               { code: "CHL_E0603", label: "HANDOVER_LOCKED" },
  ORDER_NOT_PAYABLE:             { code: "CHL_E0604", label: "ORDER_NOT_PAYABLE" },
  CANCELLATION_NOT_ALLOWED:      { code: "CHL_E0605", label: "CANCELLATION_NOT_ALLOWED" },
  OWN_STORE_ORDER:               { code: "CHL_E0606", label: "OWN_STORE_ORDER" },

  // ── Pay for Me / community ──────────────────────────────────
  PAYMENT_REQUEST_INVALID:       { code: "CHL_E0701", label: "PAYMENT_REQUEST_INVALID" },
  PAYMENT_REQUEST_EXPIRED:       { code: "CHL_E0702", label: "PAYMENT_REQUEST_EXPIRED" },
  PAYMENT_REQUEST_PAID:          { code: "CHL_E0703", label: "PAYMENT_REQUEST_PAID" },
  COMMUNITY_REQUEST_CLOSED:      { code: "CHL_E0710", label: "COMMUNITY_REQUEST_CLOSED" },
  COMMUNITY_REQUEST_RESERVED:    { code: "CHL_E0711", label: "COMMUNITY_REQUEST_RESERVED" },
  COMMUNITY_LIMIT_REACHED:       { code: "CHL_E0712", label: "COMMUNITY_LIMIT_REACHED" },
  COMMUNITY_NOT_ELIGIBLE:        { code: "CHL_E0713", label: "COMMUNITY_NOT_ELIGIBLE" },

  // ── Notifications ────────────────────────────────────────────
  PUSH_NOT_AVAILABLE:            { code: "CHL_E0810", label: "PUSH_NOT_AVAILABLE" },
  PUSH_NO_DEVICES:               { code: "CHL_E0811", label: "PUSH_NO_DEVICES" },

  // ── Files ────────────────────────────────────────────────────
  FILE_INVALID:                  { code: "CHL_E0901", label: "FILE_INVALID" },

  // ── Payments & refunds ───────────────────────────────────────
  PAYMENTS_UNAVAILABLE:          { code: "CHL_E1001", label: "PAYMENTS_UNAVAILABLE" },
  PAYMENT_NOT_CONFIRMED:         { code: "CHL_E1002", label: "PAYMENT_NOT_CONFIRMED" },
  PAYMENT_IN_PROGRESS:           { code: "CHL_E1003", label: "PAYMENT_IN_PROGRESS" },
  REFUND_NOT_ALLOWED:            { code: "CHL_E1010", label: "REFUND_NOT_ALLOWED" },
  PAYOUT_SETUP_FAILED:           { code: "CHL_E1020", label: "PAYOUT_SETUP_FAILED" },

  // ── Fallback ─────────────────────────────────────────────────
  INTERNAL_SERVER_ERROR:         { code: "CHL_E9999", label: "INTERNAL_SERVER_ERROR" },
} as const;

export type ErrorCodeKey = keyof typeof ErrorCodes;
export type ErrorCodeDef = (typeof ErrorCodes)[ErrorCodeKey];
