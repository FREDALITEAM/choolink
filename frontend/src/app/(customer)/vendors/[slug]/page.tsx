import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { StorefrontView } from "@/features/marketplace/StorefrontView";
import type { StorefrontDto } from "@/lib/api/types/marketplace";
import { publicGet } from "@/lib/marketplace/server";
import { VendorSchema } from "@/features/seo/public";
import { SITE_URL, seoPaths } from "@/lib/seo/site";

type Props = { params: Promise<{ slug: string }> };

async function loadStorefront(slug: string): Promise<StorefrontDto> {
  if (!/^[a-z0-9-]{1,80}$/i.test(slug)) notFound();
  const data = await publicGet<StorefrontDto>(`marketplace/vendors/${slug}`);
  if (!data) notFound();
  return data;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { vendor } = await loadStorefront((await params).slug);
  const description =
    vendor.description ??
    `Order from ${vendor.name} in ${vendor.location.area}, ${vendor.location.town}.`;
  const image = vendor.coverUrl ?? vendor.logoUrl;
  const path = seoPaths.vendor(vendor.slug);
  return {
    title: `${vendor.name} – ${vendor.location.area}, ${vendor.location.town} | Order online`,
    description,
    alternates: { canonical: `${SITE_URL()}${path}` },
    openGraph: {
      title: vendor.name,
      description,
      type: "website",
      ...(image ? { images: [{ url: image }] } : {}),
    },
  };
}

async function Content({ params }: Props) {
  const data = await loadStorefront((await params).slug);
  return (
    <>
      <VendorSchema data={data} />
      <StorefrontView data={data} />
    </>
  );
}

export default function StorefrontPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-56 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      }
    >
      <Content params={params} />
    </Suspense>
  );
}
