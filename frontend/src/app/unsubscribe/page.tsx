import { UnsubscribeView } from "@/features/account/UnsubscribeView";

export const metadata = { title: "Offers and news preferences" };
export const instant = false;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return <UnsubscribeView token={token ?? ""} />;
}
