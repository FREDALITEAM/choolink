import { pesewasToGhs } from "@/lib/money/money";

/** Columns every public meal query selects from `live_meal_deals ld` (null when no deal is on right now). */
export const DEAL_COLS = `ld.deal_price_pesewas AS deal_price, ld.regular_pesewas AS deal_regular, ld.ends_at AS deal_ends_at, ld.remaining AS deal_remaining,
  CASE WHEN m.stock_quantity IS NOT NULL AND m.stock_quantity <= 10 AND COALESCE((SELECT value::text FROM platform_settings WHERE key = 'menu.stock_tracking'), 'true') <> 'false' THEN m.stock_quantity END AS stock_left`;
export const DEAL_JOIN = `LEFT JOIN live_meal_deals ld ON ld.meal_id = m.id`;
/** The price a customer pays for one portion right now. */
export const EFFECTIVE_PRICE = `COALESCE(ld.deal_price_pesewas, m.price_pesewas)`;

export interface DealCols { deal_price?: number | null; deal_regular?: number | null; deal_ends_at?: Date | null; deal_remaining?: number | null; stock_left?: number | null }

/** `priceGhs` is always what the customer pays now; `regularPriceGhs` and `deal` appear only while a deal is on. */
export function dealFields(r: DealCols, regular: number) {
  const stockLeft = r.stock_left ?? null; // shown only when 10 or fewer are left ("Only 4 left")
  if (r.deal_price === null || r.deal_price === undefined) return { priceGhs: pesewasToGhs(regular), regularPriceGhs: null as string | null, deal: null, stockLeft };
  const reg = r.deal_regular ?? regular;
  return {
    stockLeft, priceGhs: pesewasToGhs(r.deal_price), regularPriceGhs: pesewasToGhs(reg),
    deal: { percentOff: Math.round(((reg - r.deal_price) / reg) * 100), endsAt: r.deal_ends_at ?? null, portionsLeft: r.deal_remaining ?? null },
  };
}
