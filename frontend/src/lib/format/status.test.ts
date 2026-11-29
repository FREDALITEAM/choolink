import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STATUS_TABLES, statusInfo } from "./status";

describe("statusInfo", () => {
  it("maps order statuses as DESIGN.md specifies", () => {
    expect(statusInfo("order", "AWAITING_PAYMENT")).toEqual({
      label: "Awaiting payment",
      tone: "warning",
    });
    expect(statusInfo("order", "AWAITING_ACCEPTANCE")).toEqual({
      label: "Waiting for vendor",
      tone: "warning",
    });
    expect(statusInfo("order", "OUT_FOR_DELIVERY")).toEqual({ label: "On the way", tone: "info" });
    expect(statusInfo("order", "EXPIRED").tone).toBe("neutral");
    expect(statusInfo("order", "REJECTED").tone).toBe("danger");
  });

  it("falls back to readable text for a value it does not know", () => {
    expect(statusInfo("order", "SOMETHING_NEW")).toEqual({
      label: "Something new",
      tone: "neutral",
    });
  });
});

describe("coverage of the backend schema", () => {
  const migration = readFileSync(
    new URL("../../../../api/src/migrations/1810000000000-InitialSchema.ts", import.meta.url),
    "utf8",
  );
  const refundMigration = readFileSync(
    new URL("../../../../api/src/migrations/1810000000003-RefundApprovalAndAlerts.ts", import.meta.url),
    "utf8",
  );

  function checkValues(constraint: string): string[] {
    const schema = constraint === "CHK_refunds_status" ? refundMigration : migration;
    const match = new RegExp(`"${constraint}" CHECK \\(\\w+ IN \\(([^)]*)\\)`).exec(schema);
    if (!match) throw new Error(`constraint ${constraint} not found`);
    return [...match[1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  }

  const cases = [
    ["order", "CHK_orders_status"],
    ["orderPayment", "CHK_orders_payment_status"],
    ["payment", "CHK_payments_status"],
    ["refund", "CHK_refunds_status"],
    ["vendor", "CHK_vendors_status"],
    ["payout", "CHK_vendors_payout_status"],
    ["storeMode", "CHK_vendors_manual_status"],
    ["payForMe", "CHK_payment_requests_status"],
    ["community", "CHK_community_requests_status"],
    ["moderation", "CHK_community_requests_moderation"],
    ["contribution", "CHK_contributions_status"],
    ["report", "CHK_community_reports_status"],
    ["user", "CHK_users_status"],
  ] as const;

  it.each(cases)("%s has every value of %s", (kind, constraint) => {
    expect(Object.keys(STATUS_TABLES[kind]).sort()).toEqual(checkValues(constraint).sort());
  });
});
