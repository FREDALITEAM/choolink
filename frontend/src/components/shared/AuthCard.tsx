import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";

type Props = { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode };

export function AuthCard({ title, description, children, footer }: Props) {
  return (
    <>
      <Card className="flex flex-col gap-5 p-5 md:p-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
            {title}
          </h1>
          {description ? (
            <p className="text-[15px] leading-[22px] text-ink-muted">{description}</p>
          ) : null}
        </div>
        {children}
      </Card>
      {footer ? (
        <p className="text-center text-[15px] leading-[22px] text-ink-muted">{footer}</p>
      ) : null}
    </>
  );
}
