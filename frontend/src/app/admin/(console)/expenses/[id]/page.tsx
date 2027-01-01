import { ExpenseDetailView } from "@/features/admin/expenses/ExpensesViews";
import { RequirePermission } from "@/features/admin/AdminContext";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Expense details" };

export default async function ExpenseDetailPage({ params }: PageProps<"/admin/expenses/[id]">) {
  const { id } = await params;
  return <RequirePermission perm={Permission.FINANCE_VIEW}><ExpenseDetailView id={id} /></RequirePermission>;
}
