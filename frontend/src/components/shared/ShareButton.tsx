"use client";

import Image from "next/image";
import { useState, type MouseEvent } from "react";
import { Check, Copy, Share2, X } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { api } from "@/lib/api/client";
import type { ShareLinkDto } from "@/lib/api/types/engagement";
import { useSetting } from "@/lib/config/ConfigProvider";
import { toast } from "@/lib/toast";

type Props = (
  | { kind: "meal"; id: string }
  | { kind: "vendor"; slug: string }
) & { onExpandedChange?: (expanded: boolean) => void };

export function ShareButton(props: Props) {
  const enabled = useSetting("sharing.enabled", false);
  const [link, setLink] = useState<ShareLinkDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showActions, setShowActions] = useState(false);
  if (!enabled) return null;

  async function share() {
    if (loading) return;
    setShowActions(true);
    props.onExpandedChange?.(true);
    if (link) return;
    setLoading(true);
    try {
      const path =
        props.kind === "meal"
          ? `share/meals/${encodeURIComponent(props.id)}`
          : `share/vendors/${encodeURIComponent(props.slug)}`;
      const { data } = await api.get<ShareLinkDto>(path);
      setLink(data);
    } catch (error) {
      setShowActions(false);
      props.onExpandedChange?.(false);
      toast.error(error);
    } finally {
      setLoading(false);
    }
  }

  async function shareWithDevice() {
    if (!link) return;
    if (!navigator.share) {
      toast.info("Device sharing isn't available here. Try WhatsApp, Facebook, or Copy.");
      return;
    }
    try {
      await navigator.share({ url: link.shortUrl });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(error);
    }
  }

  function useDeviceShare(event: MouseEvent<HTMLAnchorElement>) {
    if (!navigator.share) return;
    event.preventDefault();
    void shareWithDevice();
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.shortUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      toast.error(error);
    }
  }

  function closeActions() {
    setShowActions(false);
    props.onExpandedChange?.(false);
  }

  return (
    <div className="flex items-start">
      {showActions ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <IconButton
            label="Share"
            title="Share"
            variant="outline"
            size="sm"
            round
            onClick={() => void shareWithDevice()}
            disabled={!link}
          >
            <Share2 size={16} strokeWidth={1.8} aria-hidden />
          </IconButton>
          {link ? (
            <a
              href={`https://wa.me/?text=${encodeURIComponent(link.shortUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Share on WhatsApp"
              title="Share on WhatsApp"
              onClick={useDeviceShare}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-white transition-[background-color,transform] duration-150 hover:bg-navy-50 active:scale-90 motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2"
            >
              <Image
                src="/icons/whatsapp.svg"
                alt=""
                aria-hidden="true"
                width={18}
                height={18}
                unoptimized
              />
            </a>
          ) : null}
          {link ? (
            <a
              href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link.shortUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Share on Facebook"
              title="Share on Facebook"
              onClick={useDeviceShare}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-white text-[#1877F2] transition-[background-color,transform] duration-150 hover:bg-navy-50 active:scale-90 motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M14.2 21v-8h2.7l.4-3h-3.1V8.1c0-.9.3-1.6 1.6-1.6h1.7V3.8c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3V10H8v3h2.8v8h3.4z" />
              </svg>
            </a>
          ) : null}
          <IconButton
            label={copied ? "Link copied" : "Copy link"}
            title={copied ? "Link copied" : "Copy link"}
            variant="outline"
            size="sm"
            round
            onClick={() => void copy()}
            disabled={!link}
          >
            {copied ? (
              <Check size={16} strokeWidth={1.8} aria-hidden />
            ) : (
              <Copy size={16} strokeWidth={1.8} aria-hidden />
            )}
          </IconButton>
          <IconButton
            label="Close share options"
            title="Close"
            variant="ghost"
            size="sm"
            round
            className="size-8"
            onClick={closeActions}
          >
            <X size={15} strokeWidth={2} aria-hidden />
          </IconButton>
        </div>
      ) : (
        <IconButton
          label={loading ? "Preparing share options" : "Share"}
          title={loading ? "Preparing share link" : "Share"}
          variant="outline"
          size="sm"
          round
          onClick={() => void share()}
          disabled={loading}
          aria-expanded={false}
        >
          <Share2 size={17} strokeWidth={1.8} aria-hidden />
        </IconButton>
      )}
    </div>
  );
}
