import type { Metadata } from "next";
import { ShortLinkView } from "@/features/share/ShortLinkView";
import { ApiError } from "@/lib/api/errors";
import type { ShareResolutionDto } from "@/lib/api/types/engagement";
import { serverFetch } from "@/lib/api/server";

type Props = { params: Promise<{ code: string }> };

export const instant = false;

async function previewFor(code: string): Promise<ShareResolutionDto | null> {
  try {
    return (await serverFetch<ShareResolutionDto>(`s/${encodeURIComponent(code)}`)).data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const resolved = await previewFor(code);
  if (!resolved) {
    return {
      title: "Shared ChooLink link",
      description: "Open this shared ChooLink meal or store.",
      robots: { index: false, follow: false },
    };
  }
  const { title, description, imageUrl } = resolved.preview;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      images: imageUrl ? [{ url: imageUrl }] : [],
    },
    twitter: {
      card: imageUrl ? "summary_large_image" : "summary",
      title,
      description,
      images: imageUrl ? [imageUrl] : [],
    },
  };
}

export default async function ShortLinkPage({ params }: Props) {
  const { code } = await params;
  return <ShortLinkView code={code} />;
}
