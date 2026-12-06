/**
 * Writes insomnia/ChooLink.insomnia.json (Insomnia v4 export) from the route manifest.
 * Run: npm run insomnia:generate. The environment ships EMPTY: fill in phones/emails/passwords locally, never commit them.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ROUTES } from "./manifest.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const id = (p, s) => `${p}_${createHash("sha1").update(s).digest("hex").slice(0, 20)}`;
const WRK = "wrk_choolink";

// Ready-to-use DEVELOPMENT values. Use the same admin email/password when you run `npm run seed:admin`,
// and paste your CRON_SECRET from .env into cronSecret. Never put production credentials here.
const ENV = {
  baseUrl: "http://localhost:3000/api/v1",
  cronSecret: "",
  customerPhone: "0241000001", customerPassword: "Passw0rd1",
  vendorPhone: "0241000003", vendorPassword: "Passw0rd1",
  adminEmail: "admin@choolink.test", adminPassword: "ChooLink@2026",
  otpCode: "", vendorOtpCode: "", activationToken: "",
  customerToken: "", customerRefreshToken: "", vendorToken: "", adminToken: "",
  vendorId: "", vendorSlug: "", zoneId: "", mealId: "", extraId: "", optionId: "", imageId: "", categoryId: "", addressId: "",
  orderId: "", paymentReference: "", payToken: "", communityId: "", deliveryToken: "", handoverCode: "",
  userId: "", staffUserId: "", adminUserId: "", roleId: "", promotionId: "", refundId: "", refundPolicyVersion: 1, sessionId: "",
  notificationId: "", pushDeviceId: "", auditId: "", settingKey: "commission.rate_percent", cronJob: "sms-dispatch",
};

/** Which environment variable fills each [param], decided by the path prefix. */
function paramVar(path, name) {
  if (name === "token") return path.startsWith("/delivery") ? "deliveryToken" : "payToken";
  if (name === "slug") return "vendorSlug";
  if (name === "reference") return "paymentReference";
  if (name === "extraId") return "extraId";
  if (name === "optionId") return "optionId";
  if (name === "imageId") return "imageId";
  if (name === "key") return "settingKey";
  if (name === "job") return "cronJob";
  if (name === "version") return "refundPolicyVersion";
  const rules = [
    [/^\/(admin\/)?(vendor\/)?orders|^\/orders/, "orderId"], [/meals/, "mealId"], [/^\/vendor\/zones/, "zoneId"], [/^\/vendor\/staff/, "staffUserId"],
    [/^\/account\/addresses/, "addressId"], [/^\/auth\/sessions/, "sessionId"], [/^\/notifications/, "notificationId"], [/^\/push\/subscriptions/, "pushDeviceId"],
    [/community/, "communityId"], [/^\/admin\/users/, "userId"], [/^\/admin\/admins/, "adminUserId"], [/^\/admin\/(analytics\/)?vendors/, "vendorId"],
    [/^\/admin\/categories/, "categoryId"], [/^\/admin\/promotions/, "promotionId"], [/^\/admin\/refunds/, "refundId"], [/^\/admin\/audit-logs/, "auditId"],
  ];
  for (const [re, v] of rules) if (re.test(path)) return v;
  throw new Error(`No variable for [${name}] in ${path}`);
}

const B = (o) => o;
const BODIES = {
  "POST /auth/register": B({ firstName: "Ama", lastName: "Mensah", phone: "{{ _.customerPhone }}", password: "{{ _.customerPassword }}" }),
  "POST /auth/verify-phone": B({ phone: "{{ _.customerPhone }}", code: "{{ _.otpCode }}" }),
  "POST /auth/resend-code": B({ phone: "{{ _.customerPhone }}", purpose: "PHONE_VERIFY" }),
  "POST /auth/refresh": B({ refreshToken: "{{ _.customerRefreshToken }}" }),
  "POST /auth/forgot-password": B({ phone: "{{ _.customerPhone }}" }),
  "POST /auth/reset-password": B({ phone: "{{ _.customerPhone }}", code: "{{ _.otpCode }}", newPassword: "NewPassw0rd" }),
  "POST /auth/activation": B({ token: "{{ _.activationToken }}", password: "Str0ng!Passw0rd" }),
  "POST /auth/change-password": B({ currentPassword: "{{ _.customerPassword }}", newPassword: "NewPassw0rd" }),
  "PATCH /account/profile": B({ firstName: "Ama", lastName: "Mensah", communityDisplayName: "Ama from Legon" }),
  "POST /account/phone": B({ phone: "0201234567" }),
  "POST /account/phone/confirm": B({ code: "{{ _.otpCode }}" }),
  "POST /account/addresses": B({ label: "Hostel", town: "Legon", area: "Akuafo Hall", landmark: "Opposite the main gate", directions: "Room 12, ground floor", recipientPhone: "{{ _.customerPhone }}", isDefault: true }),
  "PATCH /account/addresses/[id]": B({ landmark: "Next to the bookshop" }),
  "POST /vendor/apply": B({
    name: "Auntie Akos Kitchen", description: "Home-style jollof, waakye and banku.", phone: "{{ _.vendorPhone }}", region: "Greater Accra", town: "Legon", area: "Okponglo",
    landmark: "Behind the Total filling station", pickupEnabled: true, deliveryEnabled: true, avgPrepMinutes: 20, ownerFullName: "Akosua Owusu", ghanaCardNumber: "GHA-123456789-0", acceptRefundPolicy: true, refundPolicyVersion: "{{ _.refundPolicyVersion }}",
    payout: { method: "MOBILE_MONEY", bankCode: "MTN", bankName: "MTN Mobile Money", accountNumber: "0241234567", accountName: "Akosua Owusu" },
  }),
  "PATCH /vendor": B({ description: "Home-style jollof, waakye and banku. Fresh every day.", avgPrepMinutes: 25 }),
  "PATCH /vendor/availability": B({ manualStatus: "OPEN", acceptingOrders: true }),
  "PUT /vendor/hours": B({ hours: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: "08:00", closesAt: "21:00" })) }),
  "POST /vendor/zones": B({ name: "Legon campus", description: "All halls on campus", feeGhs: "5.00", minOrderGhs: "20.00" }),
  "PATCH /vendor/zones/[id]": B({ name: "Legon campus", feeGhs: "6.00", isActive: true }),
  "PUT /vendor/payout": B({ method: "MOBILE_MONEY", bankCode: "MTN", bankName: "MTN Mobile Money", accountNumber: "0241234567", accountName: "Akosua Owusu" }),
  "POST /vendor/staff": B({ phone: "0501234567" }),
  "POST /vendor/meals": B({ name: "Jollof rice with chicken", description: "Smoky party jollof with grilled chicken and shito.", categoryId: "{{ _.categoryId }}", priceGhs: "45.00", prepMinutes: 15,
    extras: [{ name: "Extra chicken", maxQuantity: 3, options: [{ label: "Drumstick", priceGhs: "10.00" }, { label: "Breast", priceGhs: "15.00" }] }, { name: "Fried plantain", priceGhs: "8.00" }] }),
  "PATCH /vendor/meals/[id]": B({ priceGhs: "48.00" }),
  "PATCH /vendor/meals/[id]/availability": B({ isAvailable: false }),
  "PATCH /vendor/meals/[id]/extras/[extraId]/availability": B({ isAvailable: false }),
  "PATCH /vendor/meals/[id]/extras/[extraId]/options/[optionId]/availability": B({ isAvailable: false }),
  "PUT /vendor/meals/[id]/images/order": B({ imageIds: ["{{ _.imageId }}"] }),
  "POST /vendor/orders/[id]/reject": B({ reason: "We have run out of chicken" }),
  "POST /vendor/orders/[id]/cancel": B({ reason: "Gas finished, we cannot cook this order" }),
  "POST /vendor/orders/[id]/cancellation": B({ approve: true, note: "No problem" }),
  "POST /vendor/orders/[id]/dispatch": B({ deliveryGuyName: "Kojo Mensah", deliveryGuyPhone: "0551234567" }),
  "POST /vendor/orders/[id]/attempt-failed": B({ note: "Customer did not pick up the phone" }),
  "POST /vendor/orders/[id]/complete": B({ code: "{{ _.handoverCode }}" }),
    "POST /orders/quote": B({ fulfilment: "DELIVERY", deliveryZoneId: "{{ _.zoneId }}", items: [{ mealId: "{{ _.mealId }}", quantity: 1, extras: [{ extraId: "{{ _.extraId }}", optionId: "{{ _.optionId }}", quantity: 1 }] }] }),
  "POST /orders": B({ paymentMode: "SELF", fulfilment: "DELIVERY", deliveryZoneId: "{{ _.zoneId }}", addressId: "{{ _.addressId }}", note: "Less pepper please",
    items: [{ mealId: "{{ _.mealId }}", quantity: 1, extras: [{ extraId: "{{ _.extraId }}", optionId: "{{ _.optionId }}", quantity: 1 }] }] }),
  "PATCH /orders/[id]/delivery": B({ delivery: { area: "Volta Hall", landmark: "Main entrance" }, recipientPhone: "{{ _.customerPhone }}" }),
  "POST /orders/[id]/cancel": B({ reason: "I ordered by mistake" }),
  "POST /orders/[id]/thank-you": B({ message: "Thank you so much, God bless you!" }),
  "POST /pay/[token]": B({ name: "Kwame", email: "kwame@example.com", phone: "0241112222", message: "Enjoy!" }),
  "POST /community/[id]/contribute": B({ name: "Kind stranger", anonymous: true, contactConsent: false, message: "Enjoy your meal" }),
  "POST /community/[id]/report": B({ reason: "SPAM", details: "Same request posted many times" }),
  "POST /push/subscriptions": B({ endpoint: "https://fcm.googleapis.com/fcm/send/example", keys: { p256dh: "BASE64URL", auth: "BASE64URL" }, deviceLabel: "Chrome on Android" }),
  "POST /push/unsubscribe": B({ endpoint: "https://fcm.googleapis.com/fcm/send/example" }),
  "POST /admin/users/[id]/deactivate": B({ reason: "Repeated abuse of the community feed" }),
  "POST /admin/admins": B({ firstName: "Esi", lastName: "Boateng", email: "esi@example.com", roleIds: ["{{ _.roleId }}"] }),
  "PUT /admin/admins/[id]/roles": B({ roleIds: ["{{ _.roleId }}"] }),
  "POST /admin/vendors/[id]/approve": B({ note: "Kitchen visited and approved" }),
  "POST /admin/vendors/[id]/reject": B({ note: "We could not verify the Ghana Card" }),
  "POST /admin/vendors/[id]/request-changes": B({ note: "Please upload a clear logo and fix the landmark" }),
  "POST /admin/vendors/[id]/suspend": B({ note: "Several customers reported undelivered orders" }),
  "PUT /admin/vendors/[id]/commission": B({ ratePercent: 8 }),
  "POST /admin/vendors/[id]/recovery-payments": B({ amountGhs: "25.00", note: "Paid back by MoMo, ref 123456" }),
  "POST /admin/categories": B({ name: "Waakye", description: "Rice and beans with all the toppings" }),
  "PATCH /admin/categories/[id]": B({ name: "Waakye", isActive: true }),
  "POST /admin/promotions": B({ kind: "FEATURED_MEAL", mealId: "{{ _.mealId }}", label: "PICKED_BY_CHOOLINK" }),
  "PUT /admin/promotions/[id]": B({ kind: "FEATURED_MEAL", mealId: "{{ _.mealId }}", label: "SPONSORED", isActive: true }),
  "POST /admin/orders/[id]/cancel": B({ reason: "Vendor could not deliver; full refund" }),
  "POST /admin/orders/[id]/complete": B({ note: "Customer confirmed by phone that the food was delivered" }),
  "POST /admin/payments/[reference]/clear-review": B({ note: "Checked on the Paystack dashboard" }),
  "POST /admin/refunds/[id]/completed-manually": B({ note: "Refunded by MoMo from the company wallet" }),
  "POST /admin/community/[id]/moderate": B({ action: "hide", note: "Contains a phone number" }),
  "PUT /admin/settings/[key]": B({ value: 10 }),
  "POST /vendor/resubmit": B({ acceptRefundPolicy: true, refundPolicyVersion: "{{ _.refundPolicyVersion }}" }),
  "POST /vendor/refund-policy/accept": B({ acceptRefundPolicy: true, refundPolicyVersion: "{{ _.refundPolicyVersion }}" }),
  "POST /admin/policies/vendor-refund": B({ title: "ChooLink Vendor Refund Policy", summary: "Clarifies how ChooLink reviews complaints about completed orders before refunding.",
    body: "# ChooLink Vendor Refund Policy\n\n(Paste the full new text here, in Markdown. It must be at least 200 characters. Published versions can never be edited; this creates the next version.)\n\n## 1. When the payer is refunded in full\n..." }),
};
const LOGIN = {
  "Login (customer)": ["customer", { identifier: "{{ _.customerPhone }}", password: "{{ _.customerPassword }}" }],
  "Login (vendor owner)": ["vendor", { identifier: "{{ _.vendorPhone }}", password: "{{ _.vendorPassword }}" }],
  "Login (administrator)": ["admin", { identifier: "{{ _.adminEmail }}", password: "{{ _.adminPassword }}" }],
};
const MULTIPART = new Set(["POST /account/avatar", "POST /vendor/logo", "POST /vendor/cover", "POST /vendor/meals/[id]/images", "POST /admin/categories/[id]/image"]);

/** After-response scripts that save ids into the environment so later requests chain. */
const SAVE = {
  "POST /auth/verify-phone": ["customerToken:b.data.accessToken", "customerRefreshToken:b.data.refreshToken"],
  "POST /vendor/apply": ["vendorId:b.data.id", "vendorSlug:b.data.slug"],
  "GET /policies/vendor-refund": ["refundPolicyVersion:b.data.version"],
  "GET /vendor": ["vendorId:b.data.id", "vendorSlug:b.data.slug"],
  "POST /vendor/zones": ["zoneId:b.data.id"],
  "POST /vendor/meals": ["mealId:b.data.id", "extraId:(b.data.extras || [])[0].id", "optionId:(b.data.extras || [])[0].options[0].id"],
  "POST /vendor/meals/[id]/images": ["imageId:(b.data.images || []).slice(-1)[0].id"],
  "POST /account/addresses": ["addressId:b.data.id"],
  "GET /marketplace/categories": ["categoryId:b.data[0].id"],
  "POST /orders": ["orderId:b.data.order.id", "paymentReference:b.data.payment && b.data.payment.reference", "communityId:b.data.community && b.data.community.id", "payToken:b.data.payForMe && b.data.payForMe.token"],
  "POST /orders/[id]/pay": ["paymentReference:b.data.reference"],
  "POST /pay/[token]": ["paymentReference:b.data.reference"],
  "POST /community/[id]/contribute": ["paymentReference:b.data.reference"],
  "GET /orders/[id]": ["handoverCode:b.data.handoverCode"],
  "POST /vendor/orders/[id]/dispatch": ["deliveryToken:b.data.deliveryLinkToken"],
  "GET /admin/roles": ["roleId:b.data[0].id"],
  "POST /admin/admins": ["adminUserId:b.data.id"],
  "GET /notifications": ["notificationId:b.data[0].id"],
  "GET /admin/refunds": ["refundId:b.data[0].id"],
  "GET /admin/promotions": ["promotionId:b.data[0].id"],
  "POST /admin/promotions": ["promotionId:b.data[0].id"],
  "GET /auth/sessions": ["sessionId:b.data.find((x) => !x.current).id"],
  "GET /admin/users": ["userId:b.data[0].id"],
  "GET /vendor/staff": ["staffUserId:b.data.find((x) => x.role === 'STAFF').userId"],
  "GET /admin/categories": ["categoryId:b.data[0].id"],
  "GET /admin/audit-logs": ["auditId:b.data[0].id"],
  "GET /community": ["communityId:b.data[0].id"],
  "POST /push/subscriptions": ["pushDeviceId:b.data.id"],
  "GET /push/subscriptions": ["pushDeviceId:b.data[0].id"],
  "GET /vendor/meals": ["mealId:b.data[0].id", "extraId:(b.data[0].extras || [])[0].id", "optionId:(b.data[0].extras || [])[0].options[0].id"],
  "GET /account/addresses": ["addressId:b.data[0].id"],
  "GET /orders": ["orderId:b.data[0].id"],
  "GET /vendor/orders": ["orderId:b.data[0].id"],
  "GET /admin/payments": ["paymentReference:b.data[0].reference"],
};
const P = (name, description, value = "") => ({ name, value, disabled: true, description });
const PAGE = [P("page", "Page number (default 1)"), P("limit", "Items per page (default 20, max 100)")];
const QUERY = {
  "GET /marketplace/meals": [P("q", "Search text", "jollof"), P("categoryId", "Category id"), P("vendorId", "Vendor id"), P("town", "Town"), P("minPriceGhs", "e.g. 10.00"), P("maxPriceGhs", "e.g. 60.00"),
    P("pickup", "true/false"), P("delivery", "true/false"), P("availableOnly", "true/false"), P("sort", "Sort order (see MarketplaceController.meals)"), ...PAGE],
  "GET /marketplace/vendors": [P("q", "Search text"), P("town", "Town"), P("openNow", "true/false"), ...PAGE],
  "GET /orders": [P("active", "true = current orders, false = past"), ...PAGE],
  "GET /vendor/orders": [P("bucket", "new | active | history"), P("status", "Order status"), P("from", "ISO date-time"), P("to", "ISO date-time"), ...PAGE],
  "GET /vendor/meals": [P("includeArchived", "true/false")],
  "GET /community": PAGE,
  "GET /notifications": [P("unreadOnly", "true/false"), P("vendorId", "Only this vendor's notifications"), ...PAGE],
  "GET /admin/users": [P("search", "Name, phone or email"), P("status", "PENDING_VERIFICATION | PENDING_ACTIVATION | ACTIVE | DEACTIVATED"), P("kind", "customer | vendor | admin"), ...PAGE],
  "GET /admin/vendors": [P("search", "Name, phone or town"), P("status", "PENDING_REVIEW | CHANGES_REQUESTED | VERIFIED | REJECTED | SUSPENDED"), P("payoutStatus", "NOT_SET | PENDING | ACTIVE | FAILED"), ...PAGE],
  "GET /admin/orders": [P("search", "Order code, e.g. CL-ABC123"), P("status", "Order status"), P("paymentMode", "SELF | PAY_FOR_ME | COMMUNITY"), P("vendorId", ""), P("customerId", ""), P("from", "ISO date-time"), P("to", "ISO date-time"), ...PAGE],
  "GET /admin/payments": [P("status", "PENDING | PAID | FAILED | ABANDONED"), P("needsReview", "true/false"), P("orderId", ""), P("vendorId", ""), ...PAGE],
  "GET /admin/refunds": [P("status", "REQUESTED | PROCESSING | COMPLETED | FAILED | NEEDS_ATTENTION"), P("orderId", ""), ...PAGE],
  "GET /admin/community": [P("status", "OPEN | FUNDED | EXPIRED | CANCELLED | CLOSED"), P("moderation", "Moderation status"), ...PAGE],
  "GET /admin/community/reports": PAGE,
  "GET /admin/audit-logs": [P("category", ""), P("action", ""), P("actorUserId", ""), P("vendorId", ""), P("entityType", ""), P("entityId", ""), P("from", "ISO date-time"), P("to", "ISO date-time"), ...PAGE],
};
const PERIOD = [{ name: "period", value: "last30", description: "today | week | month | last30 | custom" }, P("from", "ISO date-time (period=custom)"), P("to", "ISO date-time (period=custom)")];

const script = (pairs) => `// Saves values from this response into the environment so later requests can use them.
if (insomnia.response.code >= 200 && insomnia.response.code < 300) {
  const b = insomnia.response.json();
${pairs.map((p) => { const [k, expr] = p.split(/:(.*)/s); return `  try { const v = ${expr}; if (v) insomnia.baseEnvironment.set('${k}', v); } catch (e) {}`; }).join("\n")}
}`;

const GROUP = (path) => {
  const s = path.split("/")[1];
  if (path.startsWith("/admin/")) {
    const t = path.split("/")[2];
    return { users: "Admin · accounts", admins: "Admin · accounts", roles: "Admin · accounts", permissions: "Admin · accounts", vendors: "Admin · vendors", "vendor-balances": "Admin · payments",
      payments: "Admin · payments", refunds: "Admin · payments", orders: "Admin · orders", categories: "Admin · marketplace", promotions: "Admin · marketplace", community: "Admin · community",
      analytics: "Admin · analytics & reports", reports: "Admin · analytics & reports", settings: "Admin · settings & audit", "audit-logs": "Admin · settings & audit", push: "Admin · settings & audit" }[t] ?? "Admin";
  }
  if (path.startsWith("/vendor/meals")) return "Vendor · menu";
  if (path.startsWith("/vendor/orders") || s === "delivery") return "Vendor · orders & handover";
  return { health: "System", config: "System", cron: "System", webhooks: "System", auth: "Authentication", account: "Account", marketplace: "Marketplace",
    vendor: "Vendor · workspace", payout: "Vendor · workspace", orders: "Orders & payment", payments: "Orders & payment", pay: "Pay for Me & community", community: "Pay for Me & community",
    notifications: "Notifications & push", push: "Notifications & push" }[s] ?? "Other";
};

const resources = [
  { _id: WRK, _type: "workspace", parentId: null, name: "ChooLink API", scope: "collection",
    description: "Imported from the ChooLink project. Development values are pre-filled. 1) Login (administrator). 2) Register + Verify phone for the customer and the vendor owner (codes print in the API terminal). 3) Work down the folders: tokens and ids chain automatically." },
  { _id: "env_choolink_base", _type: "environment", parentId: WRK, name: "Base Environment", data: ENV, dataPropertyOrder: null, color: null, isPrivate: false, metaSortKey: 1 },
];
const groups = new Map();
const groupId = (name) => {
  if (!groups.has(name)) {
    const gid = id("fld", name);
    groups.set(name, gid);
    resources.push({ _id: gid, _type: "request_group", parentId: WRK, name, metaSortKey: -1000 * (groups.size), environment: {} });
  }
  return groups.get(name);
};

// Folders in the order you normally work through them.
for (const f of ["System", "Authentication", "Account", "Marketplace", "Vendor · workspace", "Vendor · menu", "Orders & payment", "Vendor · orders & handover",
  "Pay for Me & community", "Notifications & push", "Admin · vendors", "Admin · orders", "Admin · payments", "Admin · community", "Admin · accounts",
  "Admin · marketplace", "Admin · analytics & reports", "Admin · settings & audit"]) groupId(f);

let sort = 0;
const push = (r) => resources.push({ settingStoreCookies: true, settingSendCookies: true, parameters: [], metaSortKey: -(++sort) * 100, ...r });

// Login requests first.
for (const [name, [who, body]] of Object.entries(LOGIN)) {
  push({ _id: id("req", name), _type: "request", parentId: groupId("Authentication"), name, method: "POST", url: "{{ _.baseUrl }}/auth/login",
    description: "Sign in with a Ghana phone number (customers, vendors) or email (administrators) and password.",
    headers: [{ name: "Content-Type", value: "application/json" }], body: { mimeType: "application/json", text: JSON.stringify(body, null, 2) }, authentication: {},
    afterResponseScript: script([`${who}Token:b.data.accessToken`, ...(who === "customer" ? ["customerRefreshToken:b.data.refreshToken"] : [])]) });
}

// Second account (vendor owner) sign-up, so the vendor flow can be tested without editing the customer requests.
const json = (o) => ({ mimeType: "application/json", text: JSON.stringify(o, null, 2) });
const CT = [{ name: "Content-Type", value: "application/json" }];
push({ _id: id("req", "register-vendor"), _type: "request", parentId: groupId("Authentication"), name: "Register (vendor owner)", method: "POST", url: "{{ _.baseUrl }}/auth/register",
  description: "Creates the account that will apply as a vendor. The SMS code prints in the API terminal (SMS_PROVIDER=console): put it in vendorOtpCode.",
  headers: CT, body: json({ firstName: "Akosua", lastName: "Owusu", phone: "{{ _.vendorPhone }}", password: "{{ _.vendorPassword }}" }), authentication: {} });
push({ _id: id("req", "verify-vendor"), _type: "request", parentId: groupId("Authentication"), name: "Verify phone (vendor owner)", method: "POST", url: "{{ _.baseUrl }}/auth/verify-phone",
  description: "Confirms the vendor owner's phone with vendorOtpCode and signs in (saves vendorToken).",
  headers: CT, body: json({ phone: "{{ _.vendorPhone }}", code: "{{ _.vendorOtpCode }}" }), authentication: {}, afterResponseScript: script(["vendorToken:b.data.accessToken"]) });
for (const [name, extra] of [["Place order (Pay for Me)", { paymentMode: "PAY_FOR_ME", payForMe: { displayName: "Ama", message: "Please help me pay for lunch" } }],
                             ["Place order (Community)", { paymentMode: "COMMUNITY", community: { displayName: "Ama from Legon", story: "Exam week and my MoMo is empty" } }]]) {
  push({ _id: id("req", name), _type: "request", parentId: groupId("Orders & payment"), name, method: "POST", url: "{{ _.baseUrl }}/orders",
    description: name.includes("Pay for Me") ? "Creates the order and a Pay for Me link (saves payToken). Open /pay/{token} as a guest to pay." : "Creates the order and posts it to the community feed (saves communityId). Needs the account to be older than community.min_account_age_hours (set it to 0 in admin settings to test).",
    headers: CT, body: json({ fulfilment: "PICKUP", items: [{ mealId: "{{ _.mealId }}", quantity: 1, extras: [] }], ...extra }),
    authentication: { type: "bearer", token: "{{ _.customerToken }}" }, afterResponseScript: script(SAVE["POST /orders"]) });
}

const shortName = (desc, method, path) => { const n = desc.split(" (")[0].split(";")[0]; return n.length <= 60 ? n : `${method} ${path}`; };
const TOKEN = { optional: "customerToken", authed: "customerToken", vendor: "vendorToken", admin: "adminToken" };
for (const [method, path, kind, , , desc] of ROUTES) {
  const key = `${method} ${path}`;
  const url = "{{ _.baseUrl }}" + path.replace(/\[(\w+)\]/g, (_, n) => `{{ _.${paramVar(path, n)} }}`);
  const headers = [];
  let body = {};
  if (MULTIPART.has(key)) body = { mimeType: "multipart/form-data", params: [{ name: "image", type: "file", fileName: "", value: "" }] };
  else if (BODIES[key]) { body = { mimeType: "application/json", text: JSON.stringify(BODIES[key], null, 2).replace(/"\{\{ _\.refundPolicyVersion \}\}"/g, "{{ _.refundPolicyVersion }}") }  /* a number, not a string */; headers.push({ name: "Content-Type", value: "application/json" }); }
  if (kind === "vendor") headers.push({ name: "X-Vendor-Id", value: "{{ _.vendorId }}" });
  // Who sends this request in a realistic test: the vendor owner applies; a guest (no sign-in) pays someone else's
  // Pay for Me link or community request; a different person (here the vendor owner) reports a request.
  const AS = { "POST /vendor/apply": "vendorToken", "GET /payout/banks": "vendorToken", "POST /community/[id]/report": "vendorToken",
               "POST /pay/[token]": null, "POST /community/[id]/contribute": null };
  const tok = key in AS ? AS[key] : TOKEN[kind];
  let authentication = tok ? { type: "bearer", token: `{{ _.${tok} }}` } : {};
  if (path.startsWith("/cron")) authentication = { type: "bearer", token: "{{ _.cronSecret }}" };
  const parameters = [];
  if (key === "GET /auth/activation") parameters.push({ name: "token", value: "{{ _.activationToken }}" });
  if (/^GET .*(analytics|\.csv)/.test(key)) parameters.push(...PERIOD);
  if (QUERY[key]) parameters.push(...QUERY[key]);
  if (key === "POST /auth/login") continue; // covered by the three Login requests
  push({ _id: id("req", key), _type: "request", parentId: groupId(GROUP(path)), name: shortName(desc, method, path), description: `${method} ${path}\n\n${desc}`,
    method, url, headers, body, authentication, parameters, ...(SAVE[key] ? { afterResponseScript: script(SAVE[key]) } : {}) });
}

mkdirSync(join(root, "insomnia"), { recursive: true });
writeFileSync(join(root, "insomnia", "ChooLink.insomnia.json"), JSON.stringify({ _type: "export", __export_format: 4, __export_date: new Date().toISOString(), __export_source: "choolink.generator", resources }, null, 2));
console.log(`Insomnia collection: ${resources.filter((r) => r._type === "request").length} requests in ${groups.size} folders`);
