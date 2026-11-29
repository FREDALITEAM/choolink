"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FoodImage } from "@/components/shared/FoodImage";
import { ImageUploader } from "@/components/shared/ImageUploader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import type { AdminCategoryDto } from "@/lib/api/types/admin";
import { toast } from "@/lib/toast";
import { adminKeys, useAdminGet, useAdminWrite } from "../data";
import { ActionDialog, AdminPage, FormProblem } from "../ui";

type Draft = { name: string; description: string; sortOrder: string; isActive: boolean };

export function CategoriesView() {
  const query = useAdminGet<AdminCategoryDto[]>("admin/categories");
  const write = useAdminWrite();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<{
    category: AdminCategoryDto | null;
    draft: Draft;
  } | null>(null);

  function open(category: AdminCategoryDto | null) {
    setEditing({
      category,
      draft: {
        name: category?.name ?? "",
        description: category?.description ?? "",
        sortOrder: String(category?.sortOrder ?? (query.data?.length ?? 0) * 10),
        isActive: category?.isActive ?? true,
      },
    });
  }

  const draft = editing?.draft;
  const setDraft = (change: Partial<Draft>) =>
    editing && setEditing({ ...editing, draft: { ...editing.draft, ...change } });

  return (
    <AdminPage
      title="Categories"
      description="The food categories customers browse. Lower numbers come first."
      actions={<Button onClick={() => open(null)}>Add category</Button>}
    >
      {query.isPending ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.data.length === 0 ? (
        <EmptyState
          title="No categories yet"
          action={<Button onClick={() => open(null)}>Add category</Button>}
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {query.data.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-3 rounded-xl border border-line bg-white p-3"
            >
              <div className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-navy-50">
                <FoodImage src={c.imageUrl} sizes="64px" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold text-navy">{c.name}</span>
                <span className="text-[13px] text-ink-muted">
                  Order {c.sortOrder} · {c.meals} meal{c.meals === 1 ? "" : "s"}
                </span>
                {c.isActive ? null : (
                  <Badge tone="neutral" className="w-fit">
                    Hidden
                  </Badge>
                )}
              </div>
              <Button size="sm" variant="outline" onClick={() => open(c)}>
                Edit
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ActionDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing?.category ? `Edit ${editing.category.name}` : "Add a category"}
        confirmLabel={editing?.category ? "Save category" : "Add category"}
        onConfirm={async () => {
          if (!draft) return;
          if (draft.name.trim().length < 2)
            throw new FormProblem("Enter a name of at least 2 characters.");
          const sortOrder = draft.sortOrder.trim() === "" ? undefined : Number(draft.sortOrder);
          if (
            sortOrder !== undefined &&
            (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10000)
          )
            throw new FormProblem("Order must be a whole number from 0 to 10000.");
          const body = {
            name: draft.name.trim(),
            description: draft.description.trim() || null,
            ...(sortOrder !== undefined ? { sortOrder } : {}),
            ...(editing?.category ? { isActive: draft.isActive } : {}),
          };
          return editing?.category
            ? write.mutateAsync({
                method: "patch",
                path: `admin/categories/${editing.category.id}`,
                body,
                fallback: "Category saved.",
              })
            : write.mutateAsync({
                method: "post",
                path: "admin/categories",
                body,
                fallback: "Category added.",
              });
        }}
      >
        {draft ? (
          <div className="flex flex-col gap-4">
            <FormField label="Name" required>
              {(c) => (
                <Input
                  {...c}
                  maxLength={60}
                  value={draft.name}
                  onChange={(e) => setDraft({ name: e.target.value })}
                />
              )}
            </FormField>
            <FormField label="Description" hint="(optional)">
              {(c) => (
                <Textarea
                  {...c}
                  rows={2}
                  maxLength={300}
                  value={draft.description}
                  onChange={(e) => setDraft({ description: e.target.value })}
                />
              )}
            </FormField>
            <FormField label="Order">
              {(c) => (
                <Input
                  {...c}
                  inputMode="numeric"
                  className="max-w-32"
                  value={draft.sortOrder}
                  onChange={(e) => setDraft({ sortOrder: e.target.value.replace(/\D/g, "") })}
                />
              )}
            </FormField>
            {editing?.category ? (
              <>
                <Checkbox
                  checked={draft.isActive}
                  onCheckedChange={(isActive) => setDraft({ isActive })}
                  description="Hidden categories don't appear in the marketplace."
                >
                  Show in the marketplace
                </Checkbox>
                <ImageUploader
                  label="Image"
                  max={1}
                  images={
                    editing.category.imageUrl
                      ? [
                          {
                            id: "image",
                            url: editing.category.imageUrl,
                            cardUrl: editing.category.imageUrl,
                            sortOrder: 0,
                          },
                        ]
                      : []
                  }
                  uploadPath={`admin/categories/${editing.category.id}/image`}
                  onUploaded={(data) => {
                    const list = data as AdminCategoryDto[];
                    const fresh = list.find((c) => c.id === editing.category?.id) ?? null;
                    if (fresh) setEditing({ ...editing, category: fresh });
                    toast.success("Image updated.");
                    void queryClient.invalidateQueries({ queryKey: adminKeys.all });
                  }}
                />
              </>
            ) : (
              <p className="text-[13px] text-ink-muted">You can add an image after saving.</p>
            )}
          </div>
        ) : null}
      </ActionDialog>
    </AdminPage>
  );
}
