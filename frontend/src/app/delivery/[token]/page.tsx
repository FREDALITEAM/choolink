import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Cloche } from "@/components/ui/Cloche";
import { DeliveryView } from "@/features/delivery/DeliveryView";

export const metadata: Metadata = {
  title: "Delivery",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

async function Content({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  return <DeliveryView token={token} />;
}

/** The delivery guy's page from his SMS: phone-sized, no account, never cached (the token is the only key). */
export default function DeliveryPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col gap-4 bg-canvas px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <Suspense fallback={<Cloche label="Opening the delivery…" className="my-12" />}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}
