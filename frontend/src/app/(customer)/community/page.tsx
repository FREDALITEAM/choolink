import { Suspense } from "react";
import { CommunityExplainer, CommunityFeed } from "@/features/community/CommunityFeed";
import { requireCommunityEnabled } from "@/features/community/enabled";
import { LoadFailed } from "@/components/customer/LoadFailed";
import { Skeleton } from "@/components/ui/Skeleton";
import type { CommunityRequestDto } from "@/lib/api/types/community";
import { publicList } from "@/lib/marketplace/server";
import { HeartHandshake, ShieldCheck, Sparkles } from "lucide-react";

export const metadata = {
  title: "Community",
  description:
    "Buy someone a meal. Open requests from people in your community, paid straight to the vendor.",
};

async function loadFirstPage() {
  try {
    return await publicList<CommunityRequestDto>("community?page=1&limit=12");
  } catch {
    return null;
  }
}

async function Content() {
  await requireCommunityEnabled();
  const first = await loadFirstPage();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 md:gap-8">
      <section
        aria-labelledby="community-title"
        className="relative isolate overflow-hidden rounded-2xl bg-navy p-5 text-white shadow-raised sm:p-7 md:rounded-3xl md:p-9"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -top-20 -right-10 size-64 rounded-full border border-gold/20 sm:size-80"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-10 -right-2 hidden size-52 rounded-full border border-white/10 sm:block"
        />
        <div className="relative z-10 flex flex-col gap-5 md:max-w-2xl">
          <span className="grid size-12 place-items-center rounded-2xl border border-gold/30 bg-white/10 text-gold">
            <HeartHandshake size={26} strokeWidth={1.7} aria-hidden />
          </span>
          <div className="flex flex-col gap-2">
            <p className="inline-flex items-center gap-2 text-[12px] leading-4 font-bold tracking-[0.12em] text-gold uppercase">
              <Sparkles size={14} strokeWidth={1.9} aria-hidden />A little kindness goes a long way
            </p>
            <h1
              id="community-title"
              className="text-[32px] leading-[1.08] font-extrabold tracking-[-0.03em] text-white sm:text-[38px] md:text-[44px]"
            >
              Good meals bring us together.
            </h1>
            <p className="max-w-xl text-[14px] leading-[21px] text-white/80 sm:text-[15px] sm:leading-[22px]">
              Help make a meal possible for someone nearby. Choose an open request and pay the
              vendor directly.
            </p>
          </div>
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[13px] leading-[18px] font-semibold text-white/90">
            <ShieldCheck size={16} strokeWidth={1.8} aria-hidden />
            Private details stay private
          </span>
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute right-8 bottom-4 hidden text-gold/15 md:block"
        >
          <HeartHandshake size={132} strokeWidth={0.8} />
        </div>
      </section>
      <CommunityExplainer />
      {first ? (
        <CommunityFeed first={first.items} hasMore={(first.meta.totalPages ?? 1) > 1} />
      ) : (
        <LoadFailed what="the community requests" />
      )}
    </div>
  );
}

export default function CommunityPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 rounded-2xl" />}>
      <Content />
    </Suspense>
  );
}
