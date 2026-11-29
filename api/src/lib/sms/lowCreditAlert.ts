import { checkRateLimit } from "@/lib/rateLimit/inMemoryRateLimiter";
import { getDataSource } from "@/database/data-source";
import { EmailService } from "@/lib/email/email.service";

const DEFAULT_THRESHOLD = 100;
const ALERT_DEDUPE_WINDOW_MS = 60 * 60 * 1000; // 1 hour

/**
 * Called after every successful SMS send with the credit mNotify reports as remaining. At or below SMS_LOW_CREDIT_THRESHOLD it emails
 * every active platform administrator, at most once an hour. ChooLink depends on SMS for sign-up codes and vendor order alerts, so
 * running out of credit is an outage. Fire-and-forget: a failure here never affects the send that triggered it.
 */
export async function checkLowCreditAlert(creditLeft: number): Promise<void> {
  const threshold = Number(process.env.SMS_LOW_CREDIT_THRESHOLD) || DEFAULT_THRESHOLD;
  if (creditLeft > threshold) return;

  const { allowed } = checkRateLimit("sms:low-credit-alert", 1, ALERT_DEDUPE_WINDOW_MS);
  if (!allowed) return;

  try {
    const db = await getDataSource();
    const admins = (await db.query(
      `SELECT DISTINCT u.email FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.is_active
        WHERE u.status = 'ACTIVE' AND u.deleted_at IS NULL AND u.email IS NOT NULL`)) as { email: string }[];
    await Promise.all(admins.map((a) => EmailService.sendNotice(a.email, {
      subject: "ChooLink: SMS credit is running low",
      title: "SMS credit is running low",
      intro: `Only ${creditLeft} SMS credits are left with the SMS provider. Sign-up codes, password resets and vendor order alerts stop when it runs out. Top up the mNotify account now.`,
    })));
  } catch (err) {
    console.error("checkLowCreditAlert: failed to notify platform admins of low SMS credit", err);
  }
}
