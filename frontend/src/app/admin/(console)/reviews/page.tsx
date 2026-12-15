import { ReviewsView } from "@/features/admin/reviews/ReviewsView";
import { RequirePermission } from "@/features/admin/AdminContext";
import { Permission } from "@/lib/auth/permissions";

export const metadata = { title: "Reviews" };

export default function AdminReviewsPage() {
  return (
    <RequirePermission perm={Permission.VENDORS_VIEW}>
      <ReviewsView />
    </RequirePermission>
  );
}
