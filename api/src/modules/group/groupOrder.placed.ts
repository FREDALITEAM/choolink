import type { EntityManager } from "typeorm";
import { rowsOf } from "@/lib/money/money";
import { writeAuditLog } from "@/lib/audit/writeAuditLog";
import { AuditAction, AuditCategory } from "@/lib/audit/auditActions";
import { notify } from "@/lib/notifications/notify";
import { NotificationType } from "@/lib/notifications/types";
import type { Actor, RequestMeta } from "@/lib/auth/actor";

/** Runs inside the order's transaction: closes the group as PLACED (only if it is still open, which the lock already guarantees) and tells the members. */
export async function markGroupPlaced(m: EntityManager, actor: Actor, group: { id: string; title: string; people: number }, orderId: string, vendorName: string, meta: RequestMeta) {
  const done = rowsOf<{ id: string }>(await m.query(`UPDATE group_orders SET status = 'PLACED', order_id = $2, placed_at = now(), closed_at = now() WHERE id = $1 AND status = 'OPEN' RETURNING id`, [group.id, orderId]));
  if (!done.length) throw new Error("Group order was not open"); // cannot happen under the row lock; rolls the whole order back if it ever did
  await writeAuditLog({ actorUserId: actor.userId, category: AuditCategory.ORDER, action: AuditAction.GROUP_ORDER_PLACED, entityType: "group_orders", entityId: group.id,
    summary: `Group order "${group.title}" placed for ${group.people} people`, newValues: { orderId, people: group.people }, meta }, m);
  const members = rowsOf<{ user_id: string }>(await m.query(`SELECT user_id FROM group_order_members WHERE group_id = $1 AND user_id <> $2`, [group.id, actor.userId])).map((r) => r.user_id);
  await notify(m, { type: NotificationType.GROUP_ORDER, userIds: members, title: `${actor.firstName} placed "${group.title}"`,
    body: `The group order from ${vendorName} was placed. See what you owe on the group page.`, url: `/groups/${group.id}`, dedupeKey: `group-placed:${group.id}`, data: { groupId: group.id, orderId } });
}
