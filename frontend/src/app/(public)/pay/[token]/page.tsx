import type { Metadata } from "next";
import { Suspense } from "react";
import { Cloche } from "@/components/ui/Cloche";
import { ErrorState } from "@/components/ui/ErrorState";
import { loadPayLink } from "@/features/payForMe/load";
import { InvalidLink, PayLinkView } from "@/features/payForMe/PayLinkView";

type Props = { params: Promise<{ token: string }> };

/** WhatsApp and other previews show who is asking, never the amount or any private detail. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const result = await loadPayLink((await params).token);
  const name = result.kind === "ok" ? result.view.requester.displayName : null;
  const title = name
    ? `${name} is asking you to pay for a meal on ChooLink`
    : "Pay for a meal on ChooLink";
  const description =
    "YƐ Me CHOO…! Pay for someone's meal securely with Mobile Money or card. No account needed.";
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, type: "website" },
  };
}

async function Content({ params }: Props) {
  const { token } = await params;
  const result = await loadPayLink(token);
  if (result.kind === "invalid") return <InvalidLink />;
  if (result.kind === "error") return <ErrorState error={result.message} />;
  return <PayLinkView token={token} view={result.view} />;
}

export default function PayLinkPage({ params }: Props) {
  return (
    <Suspense fallback={<Cloche label="Opening the request…" className="my-12" />}>
      <Content params={params} />
    </Suspense>
  );
}
