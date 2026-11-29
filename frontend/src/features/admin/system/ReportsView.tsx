"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { BFF_BASE, buildQuery } from "@/lib/api/client";
import { DEFAULT_PERIOD, PeriodPicker, periodQuery, type PeriodState } from "../PeriodPicker";
import { AdminPage } from "../ui";

const REPORTS = [
  {
    path: "admin/reports/orders.csv",
    title: "Orders",
    description:
      "Every order paid in the period: status, who paid, vendor, items, totals, commission and refunds.",
  },
  {
    path: "admin/reports/commission.csv",
    title: "Commission by vendor",
    description:
      "Commission, commission given back on refunds, Paystack fees, net platform revenue and what was settled to each vendor.",
  },
];

/** CSV downloads stream straight through the BFF (GET, so no CSRF header is needed). */
export function ReportsView() {
  const [period, setPeriod] = useState<PeriodState>(DEFAULT_PERIOD);
  const query = periodQuery(period);
  return (
    <AdminPage
      title="Reports"
      description="Download CSV files for the period you choose. Times are Ghana time."
    >
      <PeriodPicker value={period} onChange={setPeriod} />
      <div className="grid gap-4 md:grid-cols-2">
        {REPORTS.map((r) => (
          <Card key={r.path} className="flex flex-col gap-3 p-4 md:p-5">
            <h2 className="text-[18px] leading-6 font-bold text-navy">{r.title}</h2>
            <p className="flex-1 text-[15px] leading-[22px] text-ink-muted">{r.description}</p>
            {query ? (
              <Button asChild variant="outline" className="w-fit">
                <a href={`${BFF_BASE}/${r.path}${buildQuery(query)}`} download>
                  <Download size={18} strokeWidth={1.75} aria-hidden />
                  Download CSV
                </a>
              </Button>
            ) : (
              <Button variant="outline" className="w-fit" disabled>
                Choose the first and last day
              </Button>
            )}
          </Card>
        ))}
      </div>
    </AdminPage>
  );
}
