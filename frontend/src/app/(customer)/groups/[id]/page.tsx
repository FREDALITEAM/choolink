import { GroupOrderView } from "@/features/group-orders/GroupOrderView";

export default async function GroupOrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <GroupOrderView id={id} />;
}
