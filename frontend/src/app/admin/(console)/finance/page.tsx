import { RequirePermission } from "@/features/admin/AdminContext";
import { FinanceView } from "@/features/admin/finance/FinanceView";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Finance" };

export default function FinancePage() {
  return <RequirePermission perm={Permission.FINANCE_VIEW}><FinanceView /></RequirePermission>;
}
