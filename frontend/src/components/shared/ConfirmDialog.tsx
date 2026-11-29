"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  /** Red confirm button for actions that cannot be undone. */
  destructive?: boolean;
  /** The confirm button works only after this exact text is typed, for example the order code. */
  typedConfirmation?: string;
  /** True while the server is answering. The dialog stays open until the parent closes it. */
  loading?: boolean;
  loadingLabel?: string;
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  destructive,
  typedConfirmation,
  loading,
  loadingLabel,
}: Props) {
  const [typed, setTyped] = useState("");
  const blocked = typedConfirmation !== undefined && typed.trim() !== typedConfirmation;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setTyped("");
        onOpenChange(next);
      }}
      title={title}
      description={description}
      dismissible={!loading}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            onClick={onConfirm}
            disabled={blocked}
            loading={loading}
            loadingLabel={loadingLabel}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {typedConfirmation !== undefined ? (
        <FormField label={`Type ${typedConfirmation} to confirm`}>
          {(control) => (
            <Input
              {...control}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
            />
          )}
        </FormField>
      ) : null}
    </Dialog>
  );
}
