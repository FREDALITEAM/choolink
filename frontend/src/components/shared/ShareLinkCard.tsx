"use client";

import { useSyncExternalStore } from "react";
import { Copy, MessageCircle, MessageSquareText, Share2 } from "lucide-react";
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
  const canShare = useSyncExternalStore(
    noopSubscribe,
    () => typeof navigator.share === "function",
    () => false,
  );
  const text = `${message} ${url}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied.");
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
    <Card className={cn("flex flex-col gap-3 p-4", className)}>
      <h2 className="text-[18px] leading-6 font-bold text-navy">{title}</h2>
      <p
        className="rounded-lg bg-navy-50 px-3 py-2.5 text-[13px] leading-[18px] font-medium break-all text-ink select-all"
        data-testid="share-url"
      >
        {url}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={copy}>
          <Copy size={18} strokeWidth={1.75} aria-hidden />
          Copy link
        </Button>
        {canShare ? (
          <Button variant="outline" onClick={share}>
            <Share2 size={18} strokeWidth={1.75} aria-hidden />
            Share
          </Button>
        ) : null}
        <Button variant="outline" asChild>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={18} strokeWidth={1.75} aria-hidden />
            WhatsApp
          </a>
        </Button>
        <Button variant="outline" asChild>
          <a href={`sms:?&body=${encodeURIComponent(text)}`}>
            <MessageSquareText size={18} strokeWidth={1.75} aria-hidden />
            SMS
          </a>
        </Button>
      </div>
    </Card>
  );
}
