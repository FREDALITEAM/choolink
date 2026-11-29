import type { MigrationInterface, QueryRunner } from "typeorm";

/**
 * ChooLink initial schema.
 *
 * Conventions (same as MaxExeat):
 *  - uuid primary keys (gen_random_uuid), timestamptz everywhere, snake_case.
 *  - Closed value sets are varchar + CHECK constraints (easy to extend in a later migration, unlike native enums).
 *  - Money is ALWAYS integer pesewas (GHS x 100). Column names end in _pesewas.
 *  - Order lines copy the meal/extra name and price at order time (the snapshot): later menu edits never change an order.
 *  - Money movement is recorded in the append-only ledger_entries table; analytics are computed from it.
 *  - Integrity that must never be broken by a code bug is enforced here (unique PAID payment per order, funded <= target, ...).
 */
export class InitialSchema1810000000000 implements MigrationInterface {
  name = "InitialSchema1810000000000";

  public async up(q: QueryRunner): Promise<void> {
    for (const sql of UP) await q.query(sql);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const sql of DOWN) await q.query(sql);
  }
}

const touch = (table: string) =>
  `CREATE TRIGGER "TRG_${table}_updated_at" BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION set_updated_at()`;

export const UP: string[] = [
  `CREATE EXTENSION IF NOT EXISTS pgcrypto`,
  // Fast "contains" search on meal and vendor names (Neon and every managed Postgres ship it).
  `CREATE EXTENSION IF NOT EXISTS pg_trgm`,
  `CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$`,

  /* ───────────────────────────── People, roles, sessions ───────────────────────────── */
  `CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    first_name varchar(60) NOT NULL,
    last_name varchar(60) NOT NULL,
    phone varchar(13),
    phone_verified_at timestamptz,
    email varchar(254),
    password_hash varchar(100),
    status varchar(24) NOT NULL DEFAULT 'PENDING_VERIFICATION',
    community_display_name varchar(40),
    avatar_key varchar(300),
    failed_login_count int NOT NULL DEFAULT 0,
    locked_until timestamptz,
    last_failed_login_at timestamptz,
    last_login_at timestamptz,
    status_reason varchar(300),
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_users_status" CHECK (status IN ('PENDING_VERIFICATION','PENDING_ACTIVATION','ACTIVE','DEACTIVATED')),
    CONSTRAINT "CHK_users_contact" CHECK (phone IS NOT NULL OR email IS NOT NULL),
    CONSTRAINT "CHK_users_phone" CHECK (phone IS NULL OR phone ~ '^\\+233[235][0-9]{8}$'),
    CONSTRAINT "CHK_users_email" CHECK (email IS NULL OR email = lower(email))
  )`,
  `CREATE UNIQUE INDEX "UQ_users_phone" ON users (phone) WHERE phone IS NOT NULL AND deleted_at IS NULL`,
  `CREATE UNIQUE INDEX "UQ_users_email" ON users (email) WHERE email IS NOT NULL AND deleted_at IS NULL`,
  touch("users"),

  // Platform (administrator) roles only. Customers need no role; vendor access comes from vendor_members.
  `CREATE TABLE roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(40) NOT NULL UNIQUE,
    name varchar(80) NOT NULL,
    description varchar(300),
    is_system boolean NOT NULL DEFAULT true,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_roles_code" CHECK (code ~ '^[A-Z][A-Z0-9_]{1,39}$')
  )`,
  touch("roles"),
  `CREATE TABLE permissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(60) NOT NULL UNIQUE,
    name varchar(120) NOT NULL,
    group_key varchar(30) NOT NULL,
    group_label varchar(60) NOT NULL,
    group_order int NOT NULL DEFAULT 0,
    sort_order int NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE role_permissions (
    role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
  )`,
  `CREATE TABLE user_roles (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id uuid NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    assigned_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, role_id)
  )`,
  `CREATE INDEX "IDX_user_roles_role" ON user_roles (role_id)`,

  `CREATE TABLE user_sessions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash char(64) NOT NULL,
    user_agent varchar(512),
    ip_address varchar(64),
    last_used_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    revoked_reason varchar(40),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX "IDX_user_sessions_user_active" ON user_sessions (user_id, last_used_at DESC) WHERE revoked_at IS NULL`,

  // Email links (administrator activation). Only the SHA-256 of the token is stored.
  `CREATE TABLE user_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose varchar(30) NOT NULL,
    token_hash char(64) NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_user_tokens_purpose" CHECK (purpose IN ('ACCOUNT_ACTIVATION'))
  )`,
  `CREATE INDEX "IDX_user_tokens_user" ON user_tokens (user_id, purpose) WHERE used_at IS NULL AND revoked_at IS NULL`,

  // SMS one-time codes. Only a hash of the code is stored; attempts are counted and capped.
  `CREATE TABLE user_otps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose varchar(30) NOT NULL,
    phone varchar(13) NOT NULL,
    code_hash char(64) NOT NULL,
    attempts int NOT NULL DEFAULT 0,
    max_attempts int NOT NULL DEFAULT 5,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_user_otps_purpose" CHECK (purpose IN ('PHONE_VERIFY','PASSWORD_RESET','PHONE_CHANGE'))
  )`,
  `CREATE INDEX "IDX_user_otps_lookup" ON user_otps (user_id, purpose, created_at DESC)`,

  `CREATE TABLE customer_addresses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label varchar(40) NOT NULL,
    town varchar(80),
    area varchar(100) NOT NULL,
    landmark varchar(150),
    directions varchar(500),
    map_url varchar(500),
    latitude numeric(9,6),
    longitude numeric(9,6),
    recipient_phone varchar(13),
    is_default boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX "IDX_customer_addresses_user" ON customer_addresses (user_id)`,
  `CREATE UNIQUE INDEX "UQ_customer_addresses_default" ON customer_addresses (user_id) WHERE is_default`,
  touch("customer_addresses"),

  `CREATE TABLE platform_settings (
    key varchar(80) PRIMARY KEY,
    value jsonb NOT NULL,
    updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  /* ───────────────────────────── Vendors ───────────────────────────── */
  `CREATE TABLE vendors (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug varchar(80) NOT NULL UNIQUE,
    name varchar(100) NOT NULL,
    description varchar(1000),
    phone varchar(13) NOT NULL,
    email varchar(254),
    logo_key varchar(300),
    cover_key varchar(300),
    region varchar(40) NOT NULL,
    town varchar(80) NOT NULL,
    area varchar(100) NOT NULL,
    landmark varchar(150),
    address_line varchar(200),
    digital_address varchar(20),
    latitude numeric(9,6),
    longitude numeric(9,6),
    status varchar(20) NOT NULL DEFAULT 'PENDING_REVIEW',
    review_note varchar(1000),
    reviewed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at timestamptz,
    verified_at timestamptz,
    owner_full_name varchar(120) NOT NULL,
    ghana_card_enc text,
    ghana_card_last4 varchar(4),
    business_registration_number varchar(40),
    payout_method varchar(20),
    payout_bank_code varchar(30),
    payout_bank_name varchar(100),
    payout_account_enc text,
    payout_account_last4 varchar(4),
    payout_account_name varchar(120),
    paystack_subaccount_code varchar(40) UNIQUE,
    payout_status varchar(20) NOT NULL DEFAULT 'NOT_SET',
    payout_error varchar(300),
    commission_rate_bps_override int,
    manual_status varchar(10) NOT NULL DEFAULT 'AUTO',
    accepting_orders boolean NOT NULL DEFAULT true,
    pickup_enabled boolean NOT NULL DEFAULT true,
    delivery_enabled boolean NOT NULL DEFAULT false,
    pickup_instructions varchar(500),
    avg_prep_minutes int NOT NULL DEFAULT 20,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_vendors_status" CHECK (status IN ('PENDING_REVIEW','CHANGES_REQUESTED','VERIFIED','REJECTED','SUSPENDED')),
    CONSTRAINT "CHK_vendors_payout_method" CHECK (payout_method IS NULL OR payout_method IN ('MOBILE_MONEY','BANK')),
    CONSTRAINT "CHK_vendors_payout_status" CHECK (payout_status IN ('NOT_SET','PENDING','ACTIVE','FAILED')),
    CONSTRAINT "CHK_vendors_manual_status" CHECK (manual_status IN ('AUTO','OPEN','CLOSED')),
    CONSTRAINT "CHK_vendors_commission" CHECK (commission_rate_bps_override IS NULL OR commission_rate_bps_override BETWEEN 0 AND 5000),
    CONSTRAINT "CHK_vendors_prep" CHECK (avg_prep_minutes BETWEEN 1 AND 240),
    CONSTRAINT "CHK_vendors_slug" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  )`,
  `CREATE INDEX "IDX_vendors_status" ON vendors (status)`,
  `CREATE INDEX "IDX_vendors_name_trgm" ON vendors USING gin (name gin_trgm_ops)`,
  touch("vendors"),

  `CREATE TABLE vendor_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role varchar(10) NOT NULL,
    added_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_vendor_members_role" CHECK (role IN ('OWNER','STAFF')),
    CONSTRAINT "UQ_vendor_members" UNIQUE (vendor_id, user_id)
  )`,
  `CREATE UNIQUE INDEX "UQ_vendor_members_owner" ON vendor_members (vendor_id) WHERE role = 'OWNER'`,
  `CREATE INDEX "IDX_vendor_members_user" ON vendor_members (user_id)`,

  // Opening hours in Ghana time (UTC+0 all year). Several ranges per day are allowed (lunch and dinner).
  `CREATE TABLE vendor_hours (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    day_of_week smallint NOT NULL,
    opens_at time NOT NULL,
    closes_at time NOT NULL,
    CONSTRAINT "CHK_vendor_hours_day" CHECK (day_of_week BETWEEN 0 AND 6),
    CONSTRAINT "CHK_vendor_hours_range" CHECK (closes_at > opens_at)
  )`,
  `CREATE INDEX "IDX_vendor_hours_vendor" ON vendor_hours (vendor_id, day_of_week)`,

  `CREATE TABLE delivery_zones (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    name varchar(80) NOT NULL,
    description varchar(300),
    fee_pesewas int NOT NULL,
    min_order_pesewas int NOT NULL DEFAULT 0,
    is_active boolean NOT NULL DEFAULT true,
    sort_order int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_delivery_zones_fee" CHECK (fee_pesewas >= 0 AND min_order_pesewas >= 0)
  )`,
  `CREATE UNIQUE INDEX "UQ_delivery_zones_name" ON delivery_zones (vendor_id, lower(name)) WHERE is_active`,
  touch("delivery_zones"),

  /* ───────────────────────────── Menu ───────────────────────────── */
  `CREATE TABLE categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(60) NOT NULL,
    slug varchar(70) NOT NULL UNIQUE,
    description varchar(300),
    image_key varchar(300),
    sort_order int NOT NULL DEFAULT 0,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX "UQ_categories_name" ON categories (lower(name))`,
  touch("categories"),

  `CREATE TABLE meals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    category_id uuid REFERENCES categories(id) ON DELETE SET NULL,
    name varchar(100) NOT NULL,
    description varchar(1000),
    price_pesewas int NOT NULL,
    is_available boolean NOT NULL DEFAULT true,
    is_archived boolean NOT NULL DEFAULT false,
    prep_minutes int,
    sort_order int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_meals_price" CHECK (price_pesewas > 0 AND price_pesewas <= 10000000),
    CONSTRAINT "CHK_meals_prep" CHECK (prep_minutes IS NULL OR prep_minutes BETWEEN 1 AND 240)
  )`,
  `CREATE INDEX "IDX_meals_vendor" ON meals (vendor_id, sort_order) WHERE NOT is_archived`,
  `CREATE INDEX "IDX_meals_category" ON meals (category_id) WHERE NOT is_archived`,
  `CREATE INDEX "IDX_meals_name_trgm" ON meals USING gin (name gin_trgm_ops)`,
  touch("meals"),

  // Every photo is stored twice: a full-size one for the meal page and a small one for feed cards (slow connections).
  `CREATE TABLE meal_images (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    meal_id uuid NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    full_key varchar(300) NOT NULL,
    card_key varchar(300) NOT NULL,
    sort_order int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX "IDX_meal_images_meal" ON meal_images (meal_id, sort_order)`,

  `CREATE TABLE meal_extras (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    meal_id uuid NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    name varchar(60) NOT NULL,
    price_pesewas int NOT NULL,
    max_quantity int NOT NULL DEFAULT 1,
    is_available boolean NOT NULL DEFAULT true,
    is_archived boolean NOT NULL DEFAULT false,
    sort_order int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_meal_extras_price" CHECK (price_pesewas >= 0 AND price_pesewas <= 1000000),
    CONSTRAINT "CHK_meal_extras_qty" CHECK (max_quantity BETWEEN 1 AND 10)
  )`,
  `CREATE INDEX "IDX_meal_extras_meal" ON meal_extras (meal_id, sort_order) WHERE NOT is_archived`,
  touch("meal_extras"),

  // One counter per meal per day; feeds "trending" alongside real orders. Never shown as a number to customers.
  `CREATE TABLE meal_view_stats (
    meal_id uuid NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    day date NOT NULL,
    views int NOT NULL DEFAULT 0,
    PRIMARY KEY (meal_id, day)
  )`,

  /* ───────────────────────────── Orders ───────────────────────────── */
  `CREATE TABLE orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(12) NOT NULL UNIQUE,
    customer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    vendor_name varchar(100) NOT NULL,
    payment_mode varchar(12) NOT NULL,
    status varchar(24) NOT NULL DEFAULT 'AWAITING_PAYMENT',
    payment_status varchar(20) NOT NULL DEFAULT 'UNPAID',
    fulfilment varchar(10) NOT NULL,
    delivery_zone_id uuid REFERENCES delivery_zones(id) ON DELETE SET NULL,
    delivery_zone_name varchar(80),
    delivery_town varchar(80),
    delivery_area varchar(100),
    delivery_landmark varchar(150),
    delivery_directions varchar(500),
    delivery_map_url varchar(500),
    delivery_latitude numeric(9,6),
    delivery_longitude numeric(9,6),
    recipient_name varchar(120) NOT NULL,
    recipient_phone varchar(13) NOT NULL,
    customer_note varchar(500),
    items_subtotal_pesewas int NOT NULL,
    delivery_fee_pesewas int NOT NULL DEFAULT 0,
    total_pesewas int NOT NULL,
    commission_rate_bps int NOT NULL,
    commission_pesewas int NOT NULL,
    payment_expires_at timestamptz,
    accept_by timestamptz,
    paid_at timestamptz,
    accepted_at timestamptz,
    preparing_at timestamptz,
    ready_at timestamptz,
    dispatched_at timestamptz,
    completed_at timestamptz,
    rejected_at timestamptz,
    cancelled_at timestamptz,
    expired_at timestamptz,
    rejection_reason varchar(300),
    cancellation_reason varchar(300),
    cancelled_by varchar(10),
    cancellation_requested_at timestamptz,
    cancellation_request_reason varchar(300),
    handover_code varchar(6) NOT NULL,
    handover_attempts int NOT NULL DEFAULT 0,
    handover_verified_at timestamptz,
    handover_method varchar(20),
    rider_name varchar(80),
    rider_phone varchar(13),
    rider_token_hash char(64),
    rider_token_expires_at timestamptz,
    delivery_attempts int NOT NULL DEFAULT 0,
    last_delivery_attempt_note varchar(300),
    row_version int NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_orders_mode" CHECK (payment_mode IN ('SELF','PAY_FOR_ME','COMMUNITY')),
    CONSTRAINT "CHK_orders_status" CHECK (status IN ('AWAITING_PAYMENT','AWAITING_ACCEPTANCE','ACCEPTED','PREPARING','READY','OUT_FOR_DELIVERY','DELIVERY_ATTEMPTED','COMPLETED','REJECTED','CANCELLED','EXPIRED')),
    CONSTRAINT "CHK_orders_payment_status" CHECK (payment_status IN ('UNPAID','PAID','REFUND_PENDING','REFUNDED','PARTIALLY_REFUNDED')),
    CONSTRAINT "CHK_orders_fulfilment" CHECK (fulfilment IN ('PICKUP','DELIVERY')),
    CONSTRAINT "CHK_orders_delivery_details" CHECK (fulfilment = 'PICKUP' OR (delivery_area IS NOT NULL AND delivery_zone_name IS NOT NULL)),
    CONSTRAINT "CHK_orders_amounts" CHECK (items_subtotal_pesewas > 0 AND delivery_fee_pesewas >= 0 AND total_pesewas = items_subtotal_pesewas + delivery_fee_pesewas),
    CONSTRAINT "CHK_orders_commission" CHECK (commission_pesewas >= 0 AND commission_pesewas <= items_subtotal_pesewas),
    CONSTRAINT "CHK_orders_cancelled_by" CHECK (cancelled_by IS NULL OR cancelled_by IN ('CUSTOMER','VENDOR','ADMIN','SYSTEM')),
    CONSTRAINT "CHK_orders_handover_code" CHECK (handover_code ~ '^[0-9]{6}$'),
    CONSTRAINT "CHK_orders_handover_method" CHECK (handover_method IS NULL OR handover_method IN ('CODE','RIDER_LINK','ADMIN_OVERRIDE'))
  )`,
  `CREATE INDEX "IDX_orders_customer" ON orders (customer_user_id, created_at DESC)`,
  `CREATE INDEX "IDX_orders_vendor_status" ON orders (vendor_id, status, created_at DESC)`,
  `CREATE INDEX "IDX_orders_vendor_time" ON orders (vendor_id, created_at DESC)`,
  `CREATE INDEX "IDX_orders_accept_by" ON orders (accept_by) WHERE status = 'AWAITING_ACCEPTANCE'`,
  `CREATE INDEX "IDX_orders_payment_expiry" ON orders (payment_expires_at) WHERE status = 'AWAITING_PAYMENT'`,
  `CREATE INDEX "IDX_orders_paid_at" ON orders (paid_at) WHERE paid_at IS NOT NULL`,
  `CREATE UNIQUE INDEX "UQ_orders_rider_token" ON orders (rider_token_hash) WHERE rider_token_hash IS NOT NULL`,
  touch("orders"),

  `CREATE TABLE order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    meal_id uuid NOT NULL REFERENCES meals(id) ON DELETE RESTRICT,
    meal_name varchar(100) NOT NULL,
    image_key varchar(300),
    unit_price_pesewas int NOT NULL,
    extras_unit_pesewas int NOT NULL DEFAULT 0,
    quantity int NOT NULL,
    line_total_pesewas int NOT NULL,
    sort_order int NOT NULL DEFAULT 0,
    CONSTRAINT "CHK_order_items_qty" CHECK (quantity BETWEEN 1 AND 50),
    CONSTRAINT "CHK_order_items_total" CHECK (line_total_pesewas = (unit_price_pesewas + extras_unit_pesewas) * quantity)
  )`,
  `CREATE INDEX "IDX_order_items_order" ON order_items (order_id)`,
  `CREATE INDEX "IDX_order_items_meal" ON order_items (meal_id)`,
  `CREATE TABLE order_item_extras (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_item_id uuid NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
    extra_id uuid NOT NULL REFERENCES meal_extras(id) ON DELETE RESTRICT,
    extra_name varchar(60) NOT NULL,
    unit_price_pesewas int NOT NULL,
    quantity int NOT NULL,
    CONSTRAINT "CHK_order_item_extras_qty" CHECK (quantity BETWEEN 1 AND 10)
  )`,
  `CREATE INDEX "IDX_order_item_extras_item" ON order_item_extras (order_item_id)`,
  `CREATE INDEX "IDX_order_item_extras_extra" ON order_item_extras (extra_id)`,

  `CREATE TABLE order_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    event varchar(40) NOT NULL,
    actor varchar(10) NOT NULL,
    actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    note varchar(500),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_order_events_actor" CHECK (actor IN ('CUSTOMER','VENDOR','ADMIN','SYSTEM','PAYER','RIDER'))
  )`,
  `CREATE INDEX "IDX_order_events_order" ON order_events (order_id, created_at)`,

  /* ───────────────────────────── Pay for Me & community ───────────────────────────── */
  // The token is a capability. Its hash finds the request; the encrypted copy lets the requester see their link again.
  `CREATE TABLE payment_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    token_hash char(64) NOT NULL UNIQUE,
    token_enc text NOT NULL,
    status varchar(12) NOT NULL DEFAULT 'OPEN',
    requester_display_name varchar(60) NOT NULL,
    message varchar(200),
    expires_at timestamptz NOT NULL,
    open_count int NOT NULL DEFAULT 0,
    paid_at timestamptz,
    payer_name varchar(80),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_payment_requests_status" CHECK (status IN ('OPEN','PAID','EXPIRED','CANCELLED'))
  )`,
  `CREATE INDEX "IDX_payment_requests_expiry" ON payment_requests (expires_at) WHERE status = 'OPEN'`,
  touch("payment_requests"),

  `CREATE TABLE community_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    requester_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    display_name varchar(40) NOT NULL,
    story varchar(300),
    status varchar(12) NOT NULL DEFAULT 'OPEN',
    moderation_status varchar(20) NOT NULL DEFAULT 'VISIBLE',
    funding_model varchar(10) NOT NULL DEFAULT 'SINGLE',
    target_pesewas int NOT NULL,
    funded_pesewas int NOT NULL DEFAULT 0,
    report_count int NOT NULL DEFAULT 0,
    reserved_until timestamptz,
    reserved_payment_id uuid,
    expires_at timestamptz NOT NULL,
    funded_at timestamptz,
    closed_at timestamptz,
    moderation_note varchar(500),
    moderated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    moderated_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_community_requests_status" CHECK (status IN ('OPEN','FUNDED','EXPIRED','CANCELLED','CLOSED')),
    CONSTRAINT "CHK_community_requests_moderation" CHECK (moderation_status IN ('VISIBLE','HIDDEN_BY_REPORTS','REMOVED')),
    CONSTRAINT "CHK_community_requests_model" CHECK (funding_model IN ('SINGLE','PARTIAL')),
    CONSTRAINT "CHK_community_requests_funding" CHECK (target_pesewas > 0 AND funded_pesewas >= 0 AND funded_pesewas <= target_pesewas)
  )`,
  `CREATE INDEX "IDX_community_requests_feed" ON community_requests (created_at DESC) WHERE status = 'OPEN' AND moderation_status = 'VISIBLE'`,
  `CREATE INDEX "IDX_community_requests_requester" ON community_requests (requester_user_id, created_at DESC)`,
  `CREATE INDEX "IDX_community_requests_expiry" ON community_requests (expires_at) WHERE status = 'OPEN'`,
  touch("community_requests"),

  /* ───────────────────────────── Payments, refunds, ledger ───────────────────────────── */
  `CREATE TABLE payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reference varchar(60) NOT NULL UNIQUE,
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    status varchar(12) NOT NULL DEFAULT 'PENDING',
    payer_kind varchar(12) NOT NULL,
    payer_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    payer_name varchar(80),
    payer_email varchar(254) NOT NULL,
    payer_phone varchar(13),
    payment_request_id uuid REFERENCES payment_requests(id) ON DELETE SET NULL,
    community_request_id uuid REFERENCES community_requests(id) ON DELETE SET NULL,
    amount_pesewas int NOT NULL,
    commission_pesewas int NOT NULL,
    recovery_pesewas int NOT NULL DEFAULT 0,
    transaction_charge_pesewas int NOT NULL,
    vendor_share_pesewas int NOT NULL,
    subaccount_code varchar(40) NOT NULL,
    authorization_url text,
    access_code varchar(100),
    paystack_transaction_id bigint,
    channel varchar(30),
    fees_pesewas int,
    paid_at timestamptz,
    failure_reason varchar(300),
    is_duplicate boolean NOT NULL DEFAULT false,
    needs_review boolean NOT NULL DEFAULT false,
    review_note varchar(500),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_payments_status" CHECK (status IN ('PENDING','PAID','FAILED','ABANDONED')),
    CONSTRAINT "CHK_payments_payer_kind" CHECK (payer_kind IN ('CUSTOMER','PAY_FOR_ME','COMMUNITY')),
    CONSTRAINT "CHK_payments_split" CHECK (amount_pesewas > 0 AND transaction_charge_pesewas = commission_pesewas + recovery_pesewas
      AND vendor_share_pesewas = amount_pesewas - transaction_charge_pesewas AND vendor_share_pesewas >= 0 AND recovery_pesewas >= 0)
  )`,
  // The money-safety rule: an order is paid at most once. A second successful charge is recorded as a duplicate and refunded.
  `CREATE UNIQUE INDEX "UQ_payments_one_paid_per_order" ON payments (order_id) WHERE status = 'PAID' AND NOT is_duplicate`,
  `CREATE INDEX "IDX_payments_order" ON payments (order_id, created_at DESC)`,
  `CREATE INDEX "IDX_payments_pending" ON payments (created_at) WHERE status = 'PENDING'`,
  `CREATE INDEX "IDX_payments_review" ON payments (created_at DESC) WHERE needs_review`,
  touch("payments"),
  `ALTER TABLE community_requests ADD CONSTRAINT "FK_community_requests_reserved_payment" FOREIGN KEY (reserved_payment_id) REFERENCES payments(id) ON DELETE SET NULL`,

  `CREATE TABLE contributions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_request_id uuid NOT NULL REFERENCES community_requests(id) ON DELETE CASCADE,
    payment_id uuid NOT NULL UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    display_name varchar(40),
    is_anonymous boolean NOT NULL DEFAULT false,
    amount_pesewas int NOT NULL,
    status varchar(12) NOT NULL DEFAULT 'PENDING',
    contact_phone varchar(13),
    contact_email varchar(254),
    contact_consent boolean NOT NULL DEFAULT false,
    message varchar(200),
    paid_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_contributions_status" CHECK (status IN ('PENDING','PAID','FAILED','REFUNDED')),
    CONSTRAINT "CHK_contributions_amount" CHECK (amount_pesewas > 0),
    CONSTRAINT "CHK_contributions_contact" CHECK (contact_consent OR (contact_phone IS NULL AND contact_email IS NULL))
  )`,
  `CREATE INDEX "IDX_contributions_request" ON contributions (community_request_id, status)`,
  `CREATE INDEX "IDX_contributions_user" ON contributions (user_id) WHERE user_id IS NOT NULL`,

  `CREATE TABLE community_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    community_request_id uuid NOT NULL REFERENCES community_requests(id) ON DELETE CASCADE,
    reporter_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason varchar(12) NOT NULL,
    details varchar(500),
    status varchar(12) NOT NULL DEFAULT 'OPEN',
    handled_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    handled_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_community_reports_reason" CHECK (reason IN ('SPAM','FRAUD','OFFENSIVE','OTHER')),
    CONSTRAINT "CHK_community_reports_status" CHECK (status IN ('OPEN','DISMISSED','ACTIONED')),
    CONSTRAINT "UQ_community_reports_once" UNIQUE (community_request_id, reporter_user_id)
  )`,
  `CREATE INDEX "IDX_community_reports_open" ON community_reports (created_at DESC) WHERE status = 'OPEN'`,

  `CREATE TABLE thank_you_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    contribution_id uuid UNIQUE REFERENCES contributions(id) ON DELETE CASCADE,
    from_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    message varchar(300) NOT NULL,
    delivery_channel varchar(10) NOT NULL,
    delivered_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_thank_you_channel" CHECK (delivery_channel IN ('IN_APP','SMS','NONE'))
  )`,
  `CREATE INDEX "IDX_thank_you_to" ON thank_you_messages (to_user_id, created_at DESC) WHERE to_user_id IS NOT NULL`,

  `CREATE TABLE refunds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    payment_id uuid NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
    amount_pesewas int NOT NULL,
    reason varchar(300) NOT NULL,
    initiated_by varchar(10) NOT NULL,
    initiated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    status varchar(16) NOT NULL DEFAULT 'REQUESTED',
    paystack_refund_id bigint,
    attempts int NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    last_error varchar(300),
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_refunds_amount" CHECK (amount_pesewas > 0),
    CONSTRAINT "CHK_refunds_initiated_by" CHECK (initiated_by IN ('CUSTOMER','VENDOR','ADMIN','SYSTEM')),
    CONSTRAINT "CHK_refunds_status" CHECK (status IN ('REQUESTED','PROCESSING','COMPLETED','FAILED','NEEDS_ATTENTION'))
  )`,
  `CREATE INDEX "IDX_refunds_order" ON refunds (order_id)`,
  `CREATE INDEX "IDX_refunds_payment" ON refunds (payment_id)`,
  `CREATE INDEX "IDX_refunds_due" ON refunds (next_attempt_at) WHERE status IN ('REQUESTED','PROCESSING')`,
  `CREATE UNIQUE INDEX "UQ_refunds_paystack" ON refunds (paystack_refund_id) WHERE paystack_refund_id IS NOT NULL`,
  touch("refunds"),

  /*
   * Append-only money ledger. Amounts are positive; the type gives the meaning:
   *   CUSTOMER_PAYMENT     money a payer paid for an order (full amount)
   *   PLATFORM_COMMISSION  ChooLink's commission kept from that payment
   *   RECOVERY_DEDUCTED    money the vendor owed (from an earlier refund) taken back from this payment
   *   VENDOR_SHARE         what Paystack settles to the vendor's subaccount for this payment
   *   PROVIDER_FEE         Paystack's fee, paid by ChooLink (bearer = account); never refunded by Paystack
   *   REFUND               money returned to a payer
   *   COMMISSION_REVERSED  the commission part of a refund (ChooLink gives up its commission)
   *   VENDOR_RECOVERY_DUE  the vendor part of a refund: the vendor was already paid, so they owe it back
   *   VENDOR_RECOVERY_SETTLED  the vendor paid it back outside Paystack (recorded by an administrator)
   */
  `CREATE TABLE ledger_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_type varchar(30) NOT NULL,
    vendor_id uuid NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    order_id uuid REFERENCES orders(id) ON DELETE RESTRICT,
    payment_id uuid REFERENCES payments(id) ON DELETE RESTRICT,
    refund_id uuid REFERENCES refunds(id) ON DELETE RESTRICT,
    amount_pesewas int NOT NULL,
    note varchar(300),
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_ledger_type" CHECK (entry_type IN ('CUSTOMER_PAYMENT','PLATFORM_COMMISSION','RECOVERY_DEDUCTED','VENDOR_SHARE','PROVIDER_FEE','REFUND','COMMISSION_REVERSED','VENDOR_RECOVERY_DUE','VENDOR_RECOVERY_SETTLED')),
    CONSTRAINT "CHK_ledger_amount" CHECK (amount_pesewas >= 0)
  )`,
  // Idempotency: a payment or refund can produce each entry type at most once, however often a webhook is replayed.
  `CREATE UNIQUE INDEX "UQ_ledger_payment_type" ON ledger_entries (payment_id, entry_type) WHERE payment_id IS NOT NULL AND refund_id IS NULL`,
  `CREATE UNIQUE INDEX "UQ_ledger_refund_type" ON ledger_entries (refund_id, entry_type) WHERE refund_id IS NOT NULL`,
  `CREATE INDEX "IDX_ledger_vendor_time" ON ledger_entries (vendor_id, created_at)`,
  `CREATE INDEX "IDX_ledger_type_time" ON ledger_entries (entry_type, created_at)`,
  `CREATE INDEX "IDX_ledger_order" ON ledger_entries (order_id)`,
  `CREATE OR REPLACE FUNCTION ledger_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN RAISE EXCEPTION 'ledger_entries is append-only'; END $$`,
  `CREATE TRIGGER "TRG_ledger_append_only" BEFORE UPDATE OR DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION ledger_append_only()`,

  /* ───────────────────────────── Notifications ───────────────────────────── */
  // In-app notifications: the source of truth a user can always open, whatever happens to push or SMS.
  `CREATE TABLE notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vendor_id uuid REFERENCES vendors(id) ON DELETE CASCADE,
    type varchar(40) NOT NULL,
    title varchar(120) NOT NULL,
    body varchar(500) NOT NULL,
    url varchar(300),
    data jsonb NOT NULL DEFAULT '{}'::jsonb,
    dedupe_key varchar(160) UNIQUE,
    read_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX "IDX_notifications_user" ON notifications (user_id, created_at DESC)`,
  `CREATE INDEX "IDX_notifications_unread" ON notifications (user_id) WHERE read_at IS NULL`,

  `CREATE TABLE push_subscriptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id uuid REFERENCES user_sessions(id) ON DELETE CASCADE,
    endpoint text NOT NULL,
    endpoint_hash char(64) NOT NULL,
    p256dh varchar(255) NOT NULL,
    auth varchar(255) NOT NULL,
    user_agent varchar(255),
    device_label varchar(100),
    is_active boolean NOT NULL DEFAULT true,
    failure_count int NOT NULL DEFAULT 0,
    last_success_at timestamptz,
    last_failure_at timestamptz,
    last_error varchar(300),
    expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX "UQ_push_subscriptions_endpoint_hash" ON push_subscriptions (endpoint_hash)`,
  `CREATE INDEX "IDX_push_subscriptions_user_active" ON push_subscriptions (user_id) WHERE is_active`,

  `CREATE TABLE push_notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
    notification_id uuid REFERENCES notifications(id) ON DELETE SET NULL,
    event_type varchar(40) NOT NULL,
    title varchar(120) NOT NULL,
    body varchar(500) NOT NULL,
    url varchar(300) NOT NULL,
    data jsonb NOT NULL DEFAULT '{}'::jsonb,
    topic varchar(32),
    urgency varchar(10) NOT NULL DEFAULT 'normal',
    ttl_seconds int NOT NULL DEFAULT 3600,
    status varchar(10) NOT NULL DEFAULT 'QUEUED',
    attempt_count int NOT NULL DEFAULT 0,
    max_attempts int NOT NULL DEFAULT 4,
    next_attempt_at timestamptz DEFAULT now(),
    processing_started_at timestamptz,
    last_attempt_at timestamptz,
    sent_at timestamptz,
    last_error_code varchar(40),
    last_error_message varchar(300),
    dedupe_key varchar(140) NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_push_notifications_status" CHECK (status IN ('QUEUED','SENDING','SENT','FAILED','SKIPPED')),
    CONSTRAINT "CHK_push_notifications_urgency" CHECK (urgency IN ('very-low','low','normal','high'))
  )`,
  `CREATE INDEX "IDX_push_notifications_due" ON push_notifications (next_attempt_at) WHERE status = 'QUEUED'`,
  `CREATE INDEX "IDX_push_notifications_subscription" ON push_notifications (subscription_id) WHERE status = 'QUEUED'`,

  // SMS outbox: OTPs and order alerts. Written inside the business transaction, sent by the dispatcher after commit.
  `CREATE TABLE sms_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    to_phone varchar(13) NOT NULL,
    body varchar(918) NOT NULL,
    kind varchar(14) NOT NULL DEFAULT 'TRANSACTIONAL',
    event_type varchar(40) NOT NULL,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    order_id uuid REFERENCES orders(id) ON DELETE SET NULL,
    status varchar(10) NOT NULL DEFAULT 'QUEUED',
    attempt_count int NOT NULL DEFAULT 0,
    max_attempts int NOT NULL DEFAULT 3,
    next_attempt_at timestamptz DEFAULT now(),
    processing_started_at timestamptz,
    last_attempt_at timestamptz,
    sent_at timestamptz,
    provider_message_id varchar(100),
    last_error varchar(300),
    dedupe_key varchar(160) UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_sms_messages_kind" CHECK (kind IN ('OTP','TRANSACTIONAL')),
    CONSTRAINT "CHK_sms_messages_status" CHECK (status IN ('QUEUED','SENDING','SENT','FAILED','SKIPPED'))
  )`,
  `CREATE INDEX "IDX_sms_messages_due" ON sms_messages (next_attempt_at) WHERE status = 'QUEUED'`,
  `CREATE INDEX "IDX_sms_messages_order" ON sms_messages (order_id) WHERE order_id IS NOT NULL`,

  /* ───────────────────────────── Promotions, audit, storage ───────────────────────────── */
  // Curated or paid placement. The label is always shown, so paid placement is never presented as organic popularity.
  `CREATE TABLE promotions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind varchar(16) NOT NULL,
    meal_id uuid REFERENCES meals(id) ON DELETE CASCADE,
    vendor_id uuid REFERENCES vendors(id) ON DELETE CASCADE,
    label varchar(20) NOT NULL DEFAULT 'PICKED_BY_CHOOLINK',
    starts_at timestamptz NOT NULL DEFAULT now(),
    ends_at timestamptz,
    sort_order int NOT NULL DEFAULT 0,
    is_active boolean NOT NULL DEFAULT true,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_promotions_kind" CHECK ((kind = 'FEATURED_MEAL' AND meal_id IS NOT NULL) OR (kind = 'FEATURED_VENDOR' AND vendor_id IS NOT NULL)),
    CONSTRAINT "CHK_promotions_label" CHECK (label IN ('PICKED_BY_CHOOLINK','SPONSORED')),
    CONSTRAINT "CHK_promotions_window" CHECK (ends_at IS NULL OR ends_at > starts_at)
  )`,
  `CREATE INDEX "IDX_promotions_live" ON promotions (kind, sort_order) WHERE is_active`,
  touch("promotions"),

  `CREATE TABLE audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_type varchar(10) NOT NULL,
    actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    vendor_id uuid REFERENCES vendors(id) ON DELETE SET NULL,
    action_category varchar(30) NOT NULL,
    action varchar(80) NOT NULL,
    entity_type varchar(40),
    entity_id uuid,
    summary varchar(500),
    old_values jsonb,
    new_values jsonb,
    ip_address varchar(64),
    user_agent varchar(512),
    request_id varchar(64),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_audit_actor" CHECK (actor_type IN ('USER','SYSTEM')),
    CONSTRAINT "CHK_audit_action" CHECK (action ~ '^[a-z0-9]+([._][a-z0-9]+)*$')
  )`,
  `CREATE INDEX "IDX_audit_logs_time" ON audit_logs (created_at DESC)`,
  `CREATE INDEX "IDX_audit_logs_entity" ON audit_logs (entity_type, entity_id)`,
  `CREATE INDEX "IDX_audit_logs_actor" ON audit_logs (actor_user_id, created_at DESC)`,
  `CREATE INDEX "IDX_audit_logs_vendor" ON audit_logs (vendor_id, created_at DESC) WHERE vendor_id IS NOT NULL`,

  `CREATE TABLE storage_delete_queue (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    storage_key varchar(400) NOT NULL UNIQUE,
    reason varchar(60) NOT NULL,
    attempts int NOT NULL DEFAULT 0,
    last_error varchar(300),
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
];

export const DOWN: string[] = [
  `DROP TABLE IF EXISTS storage_delete_queue, audit_logs, promotions, sms_messages, push_notifications, push_subscriptions, notifications,
     ledger_entries, refunds, thank_you_messages, community_reports, contributions, payments, community_requests, payment_requests,
     order_events, order_item_extras, order_items, orders, meal_view_stats, meal_extras, meal_images, meals, categories, delivery_zones,
     vendor_hours, vendor_members, vendors, platform_settings, customer_addresses, user_otps, user_tokens, user_sessions, user_roles,
     role_permissions, permissions, roles, users CASCADE`,
  `DROP FUNCTION IF EXISTS ledger_append_only()`,
  `DROP FUNCTION IF EXISTS set_updated_at()`,
];
