import { RequirePermission } from "@/features/admin/AdminContext";
import { ExpensesView } from "@/features/admin/expenses/ExpensesViews";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Expenses" };

export default function ExpensesPage() {
  return <RequirePermission perm={Permission.FINANCE_VIEW}><ExpensesView /></RequirePermission>;
}
