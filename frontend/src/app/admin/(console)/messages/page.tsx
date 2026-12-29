import { RequirePermission } from "@/features/admin/AdminContext";
import { MessagesList } from "@/features/admin/messages/MessagesList";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Messages" };

export default function Page() {
  return (
    <RequirePermission perm={Permission.MESSAGES_SEND}>
      <MessagesList />
    </RequirePermission>
  );
}
