import { RequirePermission } from "@/features/admin/AdminContext";
import { MessageDetail } from "@/features/admin/messages/MessageDetail";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Message delivery" };

export default async function Page({ params }: PageProps<"/admin/messages/[id]">) {
  const { id } = await params;
  return (
    <RequirePermission perm={Permission.MESSAGES_SEND}>
      <MessageDetail id={id} />
    </RequirePermission>
  );
}
