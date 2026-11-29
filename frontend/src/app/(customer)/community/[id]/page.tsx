import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { CommunityRequestView } from "@/features/community/CommunityRequestView";
import { requireCommunityEnabled } from "@/features/community/enabled";
import { ApiError } from "@/lib/api/errors";
import { serverFetch } from "@/lib/api/server";
import type { CommunityRequestDto } from "@/lib/api/types/community";

type Props = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(id: string): Promise<CommunityRequestDto> {
  await connection();
  await requireCommunityEnabled();
  if (!UUID.test(id)) notFound();
  try {
    return (await serverFetch<CommunityRequestDto>(`community/${id}`, { cache: "no-store" })).data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await load((await params).id);
  const title = `${r.displayName ?? "Someone"} is asking for a meal`;
  return {
    title,
    description: `${r.mealSummary} from ${r.vendor.name}. Help with the whole meal on ChooLink.`,
    openGraph: { title },
  };
}

async function Content({ params }: Props) {
  const { id } = await params;
  return <CommunityRequestView id={id} initial={await load(id)} />;
}

export default function CommunityRequestPage({ params }: Props) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-96 w-full max-w-xl rounded-xl" />}>
      <Content params={params} />
    </Suspense>
  );
}
