import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LANDINGS } from "@/features/seo/content";
import { landingMetadata, SeoLandingPage } from "@/features/seo/public";

type Props = { params: Promise<{ landing: string }> };

export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return landingMetadata((await params).landing);
}

export default async function LandingPage({ params }: Props) {
  const { landing } = await params;
  if (!LANDINGS[landing]) notFound();
  return <SeoLandingPage slug={landing} />;
}
