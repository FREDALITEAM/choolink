import { RequirePermission } from "@/features/admin/AdminContext";
import { MessageCompose } from "@/features/admin/messages/MessageCompose";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "New message" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ compose?: string }>;
}) {
  const { compose } = await searchParams;
  return (
    <RequirePermission perm={Permission.MESSAGES_SEND}>
      <MessageCompose key={compose ?? "new"} />
    </RequirePermission>
  );
}
