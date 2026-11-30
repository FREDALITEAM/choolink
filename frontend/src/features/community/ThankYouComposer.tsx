"use client";

import { useState, useSyncExternalStore } from "react";
import { Heart, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { NetworkButton } from "@/components/ui/NetworkButton";
import { Card } from "@/components/ui/Card";
import { FormAlert } from "@/components/ui/FormAlert";
import { FormField } from "@/components/ui/FormField";
import { Textarea } from "@/components/ui/Textarea";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { OrderDto } from "@/lib/api/types/order";
import { useSendThankYou } from "./hooks";

const SUGGESTED = [
  "Thank you for treating me! You made my day.",
  "God bless you, this meant a lot 🙏",
  "Your kindness filled my heart as well as my stomach. Thank you!",
  "I really appreciate you sharing this meal with me 💛",
];
const seenKey = (orderId: string) => `cl_covered_seen:${orderId}`;
const sentKey = (orderId: string) => `cl_thanked:${orderId}`;

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function write(key: string) {
  try {
    localStorage.setItem(key, "1");
  } catch {
    // A blocked storage only means the banner may show again.
  }
}
const noop = () => () => {};

/**
 * For a meal someone else paid for: the "covered" moment once, then an optional thank-you. Nothing on the order depends on it.
 * The in-app note reaches a payer only if they have an account; WhatsApp works for anyone the recipient knows.
 */
export function ThankYouComposer({ order }: { order: OrderDto }) {
  const send = useSendThankYou(order.id);
  const seenBefore = useSyncExternalStore(
    noop,
    () => read(seenKey(order.id)),
    () => true,
  );
  const sentBefore = useSyncExternalStore(
    noop,
    () => read(sentKey(order.id)),
    () => false,
  );
  const [message, setMessage] = useState(SUGGESTED[0]);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  if (order.paymentMode === "SELF" || order.paymentStatus !== "PAID") return null;
  const payForMe = order.paymentMode === "PAY_FOR_ME";
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${message.trim() || SUGGESTED[0]} (order ${order.code} on ChooLink)`)}`;

  async function submit() {
    const text = message.trim();
    if (text.length < 2) {
      setError("Write a short message first.");
      return;
    }
    setError(null);
    try {
      const sent = await send.mutateAsync(text);
      write(sentKey(order.id));
      setResult(
        sent.deliveryChannel === "IN_APP"
          ? "Sent. They will see it in ChooLink."
          : sent.deliveryChannel === "SMS"
            ? "Sent by SMS."
            : "Saved. They paid without an account, so share your thanks on WhatsApp if you know them.",
      );
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        write(sentKey(order.id));
        setResult("You already said thank you for this meal.");
        return;
      }
      setError(errorMessage(failure));
    }
  }

  return (
    <Card className="flex flex-col gap-3 p-4 md:p-5">
      {!seenBefore && !dismissed ? (
        <FormAlert tone="success">
          Your meal is covered! Enjoy your chop. Someone made it possible.{" "}
          <button
            type="button"
            className="font-semibold underline underline-offset-4"
            onClick={() => {
              write(seenKey(order.id));
              setDismissed(true);
            }}
          >
            OK
          </button>
        </FormAlert>
      ) : null}
      <h2 className="flex items-center gap-2 text-[18px] leading-6 font-bold text-navy">
        <Heart size={20} strokeWidth={1.75} aria-hidden className="text-gold" />
        Say thank you
      </h2>
      {sentBefore && !result ? (
        <p className="text-[15px] text-ink-muted">You already said thank you for this meal.</p>
      ) : result ? (
        <div role="status" className="rounded-xl border border-gold/35 bg-[#FFF9E9] p-4 text-center">
          <Heart size={25} className="mx-auto mb-2 text-gold" fill="currentColor" aria-hidden />
          <p className="text-[17px] font-bold text-navy">A little kindness sent 💛</p>
          <p className="mt-1 text-[14px] leading-5 text-ink">{result}</p>
        </div>
      ) : (
        <>
          <FormField
            label="Your message"
            help={
              payForMe
                ? "The note in ChooLink reaches them only if they have a ChooLink account."
                : "It reaches them in ChooLink, or by SMS if they agreed to it."
            }
            error={error ?? undefined}
          >
            {(c) => (
              <Textarea
                {...c}
                rows={2}
                maxLength={300}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            )}
          </FormField>
          <p className="text-right text-[12px] tabular-nums text-ink-muted" aria-live="polite">
            {message.length}/300
          </p>
          <div className="flex flex-wrap gap-2" aria-label="Suggested thank-you messages">
            {SUGGESTED.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => setMessage(suggestion)}
                className="rounded-full border border-gold/50 bg-[#FFF9E9] px-3 py-1.5 text-left text-[13px] leading-[18px] text-navy hover:bg-gold-100 focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
              >
                {suggestion}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <NetworkButton
              variant="secondary"
              onClick={submit}
              loading={send.isPending}
              loadingLabel="Sending…"
            >
              Send thank-you
            </NetworkButton>
            {payForMe ? (
              <Button asChild variant="outline">
                <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                  <MessageCircle size={18} strokeWidth={1.75} aria-hidden />
                  Thank them on WhatsApp
                </a>
              </Button>
            ) : null}
          </div>
        </>
      )}
      {result && payForMe ? (
        <Button asChild variant="outline" className="w-fit">
          <a href={whatsapp} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={18} strokeWidth={1.75} aria-hidden />
            Thank them on WhatsApp
          </a>
        </Button>
      ) : null}
    </Card>
  );
}
