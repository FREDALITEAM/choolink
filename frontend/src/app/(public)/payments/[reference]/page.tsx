import { Suspense } from "react";
import { Cloche } from "@/components/ui/Cloche";
import { PaymentResultView } from "@/features/orders/PaymentResultView";

export const metadata = { title: "Payment", robots: { index: false } };

async function Content({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  return <PaymentResultView reference={decodeURIComponent(reference)} />;
}

export default function PaymentPage({ params }: { params: Promise<{ reference: string }> }) {
  return (
    <Suspense fallback={<Cloche label="Confirming your payment…" size="lg" className="my-12" />}>
      <Content params={params} />
    </Suspense>
  );
}
