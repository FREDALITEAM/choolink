"use client";

import { useState } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { AdminTable, ActionDialog, AdminPage, FilterSelect, Filters, SearchFilter, useUrlFilters } from "@/features/admin/ui";
import { ReviewStars } from "@/components/shared/ReviewRating";
import type { Column } from "@/components/ui/DataTable";
import type { AdminReviewDto } from "@/lib/api/types/review";
import { formatDateTime } from "@/lib/format/dates";
import { Permission, hasPermission } from "@/lib/auth/permissions";
import { useAdmin } from "@/features/admin/AdminContext";
import { useAdminList, useAdminWrite } from "@/features/admin/data";
import { toast } from "@/lib/toast";

const FILTER_KEYS = ["status", "vendorId", "maxRating", "search"] as const;

export function ReviewsView() {
  const router = useRouter();
  const me = useAdmin();
  const canManage = hasPermission(me.permissions, Permission.VENDORS_MANAGE);
  const filters = useUrlFilters(FILTER_KEYS);
  const query = useAdminList<AdminReviewDto>("admin/reviews", {
    status: filters.values.status || undefined,
    vendorId: filters.values.vendorId || undefined,
    maxRating: filters.values.maxRating || undefined,
    search: filters.values.search || undefined,
    page: filters.page,
  });
  const write = useAdminWrite();
  const [hiding, setHiding] = useState<AdminReviewDto | null>(null);

  const columns: readonly Column<AdminReviewDto>[] = [
    {
      key: "vendor",
      header: "Vendor",
      cell: (review) => (
        <span className="flex flex-col">
          <span className="font-semibold text-navy">{review.vendor.name}</span>
          <span className="text-[12px] text-ink-muted">{review.vendor.slug}</span>
        </span>
      ),
    },
    { key: "order", header: "Order", cell: (review) => review.orderCode },
    {
      key: "rating",
      header: "Stars",
      cell: (review) => <ReviewStars rating={review.rating} />,
    },
    {
      key: "comment",
      header: "Comment",
      cell: (review) => (
        <span className="block max-w-64 whitespace-pre-wrap break-words">
          {review.comment ?? "No written comment."}
          {review.status === "HIDDEN" && review.hiddenReason ? (
            <span className="mt-1 block text-[12px] text-danger">
              Hidden reason: {review.hiddenReason}
            </span>
          ) : null}
        </span>
      ),
    },
    { key: "reviewer", header: "Reviewer", cell: (review) => review.reviewerName },
    {
      key: "date",
      header: "Date",
      cell: (review) => formatDateTime(review.createdAt) || "—",
    },
    {
      key: "status",
      header: "Status",
      cell: (review) => (
        <Badge tone={review.status === "VISIBLE" ? "success" : "neutral"}>
          {review.status === "VISIBLE" ? "Visible" : "Hidden"}
        </Badge>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      cell: (review) => {
        if (!canManage) return null;
        return review.status === "VISIBLE" ? (
          <Button size="sm" variant="outline" onClick={() => setHiding(review)}>
            Hide
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={write.isPending}
            onClick={() =>
              void write
                .mutateAsync({
                  method: "post",
                  path: `admin/reviews/${review.id}/unhide`,
                  fallback: "Review is visible again.",
                })
                .catch((error) => toast.error(error))
            }
          >
            Show again
          </Button>
        );
      },
    },
  ];

  return (
    <AdminPage
      title="Reviews"
      description="Review customer feedback and take action when a review breaks the rules."
    >
      <Filters>
        <FilterSelect
          label="Status"
          value={filters.values.status}
          onChange={(value) => filters.set({ status: value })}
          options={[
            { value: "VISIBLE", label: "Visible" },
            { value: "HIDDEN", label: "Hidden" },
          ]}
        />
        <SearchFilter
          label="Search"
          value={filters.values.search}
          onChange={(value) => filters.set({ search: value })}
          placeholder="Vendor, order code or comment"
        />
        <Button
          variant={filters.values.maxRating === "2" ? "primary" : "outline"}
          aria-pressed={filters.values.maxRating === "2"}
          onClick={() =>
            filters.set({ maxRating: filters.values.maxRating === "2" ? "" : "2" })
          }
        >
          Low ratings (1–2 stars)
        </Button>
      </Filters>
      <AdminTable
        query={query}
        columns={columns}
        getRowId={(review) => review.id}
        caption="Customer reviews"
        emptyTitle="No reviews found"
        emptyDescription="Try changing the filters or search."
        onPage={(page) => filters.set({ page })}
        onRowClick={(review) => router.push(`/admin/vendors/${review.vendor.id}` as Route)}
      />
      <ActionDialog
        open={hiding !== null}
        onOpenChange={(open) => {
          if (!open) setHiding(null);
        }}
        title="Hide this review?"
        description="The review will no longer be shown publicly. Add a clear reason for the record."
        confirmLabel="Hide review"
        destructive
        note={{
          label: "Reason",
          min: 3,
          max: 300,
          placeholder: "Explain why this review breaks the rules.",
        }}
        onConfirm={(reason) =>
          write.mutateAsync({
            method: "post",
            path: `admin/reviews/${hiding?.id}/hide`,
            body: { reason },
            fallback: "Review hidden.",
          })
        }
      />
    </AdminPage>
  );
}
