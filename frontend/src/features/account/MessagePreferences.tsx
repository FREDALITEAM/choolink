"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormAlert } from "@/components/ui/FormAlert";
import { Skeleton } from "@/components/ui/Skeleton";
import { Switch } from "@/components/ui/Switch";
import { RateLimitNotice } from "@/components/shared/RateLimitNotice";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

type Preferences = { promotionalMessages: boolean };
const key = ["account", "message-preferences"] as const;

export function MessagePreferences() {
  const client = useQueryClient();
  const preferences = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) =>
      (await api.get<Preferences>("account/message-preferences", { signal })).data,
  });
  const update = useMutation({
    mutationFn: async (promotionalMessages: boolean) =>
      (
        await api.put<Preferences>("account/message-preferences", {
          body: { promotionalMessages },
        })
      ).data,
    onSuccess: (data) => client.setQueryData(key, data),
  });

  return (
    <Card className="flex flex-col gap-3 p-4 md:p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[18px] leading-6 font-bold text-navy">Offers and news</h2>
          <p className="mt-1 text-[14px] leading-5 text-ink-muted">
            Account and order messages always arrive. This only controls offers and news.
          </p>
        </div>
        {preferences.isSuccess ? (
          <Switch
            checked={preferences.data.promotionalMessages}
            disabled={update.isPending}
            aria-label="Receive offers and news"
            onCheckedChange={(checked) => update.mutate(checked)}
          />
        ) : null}
      </div>
      {preferences.isPending ? <Skeleton className="h-5 w-32" /> : null}
      {preferences.isError ? (
        <div className="flex flex-col gap-2">
          <ErrorState
            error={preferences.error}
            onRetry={() => void preferences.refetch()}
            retrying={preferences.isFetching}
          />
          <RateLimitNotice error={preferences.error} />
        </div>
      ) : null}
      {update.isError ? (
        <div className="flex flex-col gap-1">
          <FormAlert>{errorMessage(update.error)}</FormAlert>
          <RateLimitNotice error={update.error} />
        </div>
      ) : null}
    </Card>
  );
}
