import { GroupInviteView } from "@/features/group-orders/GroupInviteView";

export default async function GroupInvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <GroupInviteView code={code} />;
}
