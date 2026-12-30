"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { Check, Copy, Link2, MessageCircle, MessageSquareText, Share2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Props = {
  /** The link to share, as the API returned it. */
  url: string;
  /** The message that goes with it, for example the Pay for Me ask. */
  message: string;
  title?: string;
  className?: string;
};

const noopSubscribe = () => () => {};

export function ShareLinkCard({ url, message, title = "Share this link", className }: Props) {
  const [copied, setCopied] = useState(false);
  const [whatsAppIconFailed, setWhatsAppIconFailed] = useState(false);
  const copiedTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canShare = useSyncExternalStore(
    noopSubscribe,
    () => typeof navigator.share === "function",
    () => false,
  );
  const text = `${message} ${url}`;

  useEffect(
    () => () => {
      if (copiedTimeout.current) clearTimeout(copiedTimeout.current);
    },
    [],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      if (copiedTimeout.current) clearTimeout(copiedTimeout.current);
      copiedTimeout.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.info("Couldn't copy automatically. Select the link and copy it.");
    }
  }

  async function share() {
    try {
      await navigator.share({ title, text: message, url });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        toast.info("Sharing didn't work here. Copy the link instead.");
      }
    }
  }

  return (
    <Card
      className={cn(
        "relative flex flex-col gap-4 overflow-hidden border-navy/10 bg-gradient-to-br from-surface via-surface to-navy-50/70 p-4 shadow-card sm:p-5",
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-12 -right-10 size-32 rounded-full bg-gold/10 blur-2xl"
      />
      <div className="relative flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gold-100 text-navy shadow-sm">
          <Link2 size={21} strokeWidth={1.8} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[18px] leading-6 font-bold text-navy">{title}</h2>
          <p className="mt-0.5 text-[13px] leading-[18px] text-ink-muted">
            Share it with someone who can help.
          </p>
        </div>
      </div>
      <div className="relative flex flex-col gap-2 rounded-xl border border-navy/10 bg-surface p-3 shadow-sm sm:flex-row sm:items-center sm:gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-navy-50 text-navy">
          <Link2 size={16} aria-hidden />
        </span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="min-w-0 flex-1 text-[14px] leading-5 font-semibold break-all text-navy underline decoration-navy/30 underline-offset-2 transition-colors hover:text-navy-700 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          data-testid="share-url"
        >
          {url}
        </a>
        <span className="sr-only" aria-live="polite">
          {copied ? "Link copied to clipboard." : ""}
        </span>
      </div>
      <div className="relative grid grid-cols-2 gap-2.5">
        <Button
          className={cn(
            "min-h-11 shadow-sm",
            copied
              ? "bg-success text-white hover:bg-success/90"
              : "bg-brand-navy text-white hover:bg-brand-navy-mid",
          )}
          onClick={copy}
          aria-live="polite"
        >
          {copied ? (
            <Check size={18} strokeWidth={2.25} aria-hidden />
          ) : (
            <Copy size={18} strokeWidth={1.9} aria-hidden />
          )}
          {copied ? "Copied" : "Copy link"}
        </Button>
        {canShare ? (
          <Button variant="outline" className="min-h-11 bg-surface shadow-sm" onClick={share}>
            <Share2 size={18} strokeWidth={1.75} aria-hidden />
            Share
          </Button>
        ) : null}
        <Button
          variant="outline"
          className="min-h-11 border-success/25 bg-success-50 text-success shadow-sm hover:bg-success/10"
          asChild
        >
          <a
            href={`https://wa.me/?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {whatsAppIconFailed ? (
              <MessageCircle size={18} strokeWidth={1.9} aria-hidden />
            ) : (
              // Keep the familiar chat icon available if the brand asset fails to load.
              <Image
                src="/icons/whatsapp.svg"
                alt=""
                aria-hidden="true"
                width="20"
                height="20"
                unoptimized
                onError={() => setWhatsAppIconFailed(true)}
              />
            )}
            WhatsApp
          </a>
        </Button>
        <Button variant="outline" className="min-h-11 bg-surface shadow-sm" asChild>
          <a href={`sms:?&body=${encodeURIComponent(text)}`}>
            <MessageSquareText size={18} strokeWidth={1.75} aria-hidden />
            SMS
          </a>
        </Button>
      </div>
    </Card>
  );
}
