"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  Bell,
  Heart,
  MoreHorizontal,
  Pencil,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  Bike,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { Cloche } from "@/components/ui/Cloche";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { DropdownMenu } from "@/components/ui/DropdownMenu";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Logo } from "@/components/ui/Logo";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { OtpInput } from "@/components/ui/OtpInput";
import { Pagination } from "@/components/ui/Pagination";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { Popover } from "@/components/ui/Popover";
import { QuantityStepper } from "@/components/ui/QuantityStepper";
import { RadioCardGroup } from "@/components/ui/RadioCardGroup";
import { Select } from "@/components/ui/Select";
import { Separator } from "@/components/ui/Separator";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { Spinner } from "@/components/ui/Spinner";
import { Switch } from "@/components/ui/Switch";
import { Tabs } from "@/components/ui/Tabs";
import { Textarea } from "@/components/ui/Textarea";
import { Tooltip } from "@/components/ui/Tooltip";
import { CategoryChip } from "@/components/shared/CategoryChip";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { CountdownPill } from "@/components/shared/CountdownPill";
import { FoodCard, FoodCardSkeleton } from "@/components/shared/FoodCard";
import { HandoverCode } from "@/components/shared/HandoverCode";
import { HorizontalScroller } from "@/components/shared/HorizontalScroller";
import { ImageUploader } from "@/components/shared/ImageUploader";
import { MaintenanceBanner } from "@/components/shared/MaintenanceBanner";
import { ConnectionBanner } from "@/components/shared/ConnectionBanner";
import { OrderTimeline } from "@/components/shared/OrderTimeline";
import { Price } from "@/components/shared/Price";
import { SectionHeader } from "@/components/shared/SectionHeader";
import { ShareLinkCard } from "@/components/shared/ShareLinkCard";
import { StatCard } from "@/components/shared/StatCard";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { VendorCard } from "@/components/shared/VendorCard";
import { ApiError } from "@/lib/api/errors";
import type { CardDto, ImageDto, OrderEventDto, VendorCardDto } from "@/lib/api/types/marketplace";
import { STATUS_TABLES, type StatusKind } from "@/lib/format/status";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const vendor = {
  id: "v1",
  name: "Auntie Ama's Kitchen",
  slug: "auntie-amas-kitchen",
  logoUrl: null,
  town: "Accra",
  area: "Osu",
  rating: null,
};
const baseMeal: CardDto = {
  id: "m1",
  name: "Jollof rice with grilled chicken and fried plantain",
  priceGhs: "45.00",
  imageUrl: null,
  categoryId: null,
  categoryName: "Rice",
  hasExtras: false,
  available: true,
  soldOut: false,
  storeOpen: true,
  pickupEnabled: true,
  deliveryEnabled: true,
  vendor,
  label: null,
};
const meals: { title: string; meal: CardDto }[] = [
  { title: "Default (quick add)", meal: baseMeal },
  {
    title: "Has extras (opens the meal sheet)",
    meal: { ...baseMeal, id: "m2", name: "Waakye special", hasExtras: true, priceGhs: "38.50" },
  },
  {
    title: "Picked by ChooLink",
    meal: {
      ...baseMeal,
      id: "m3",
      name: "Banku and tilapia",
      label: "PICKED_BY_CHOOLINK",
      priceGhs: "60.00",
    },
  },
  {
    title: "Sponsored",
    meal: { ...baseMeal, id: "m4", name: "Kelewele", label: "SPONSORED", priceGhs: "15.00" },
  },
  {
    title: "Sold out",
    meal: {
      ...baseMeal,
      id: "m5",
      name: "Fufu and light soup",
      soldOut: true,
      available: false,
      priceGhs: "52.00",
    },
  },
  {
    title: "Store closed",
    meal: {
      ...baseMeal,
      id: "m6",
      name: "Red red",
      storeOpen: false,
      available: false,
      priceGhs: "30.00",
    },
  },
];

const vendors: VendorCardDto[] = [
  {
    id: "v1",
    name: "Auntie Ama's Kitchen",
    slug: "auntie-amas-kitchen",
    logoUrl: null,
    coverUrl: null,
    town: "Accra",
    area: "Osu",
    rating: null,
    isOpen: true,
    pickupEnabled: true,
    deliveryEnabled: true,
    avgPrepMinutes: 25,
    mealCount: 14,
  },
  {
    id: "v2",
    name: "Chop Bar 233",
    slug: "chop-bar-233",
    logoUrl: null,
    coverUrl: null,
    town: "Kumasi",
    area: "Adum",
    rating: null,
    isOpen: false,
    pickupEnabled: true,
    deliveryEnabled: false,
    avgPrepMinutes: 15,
    label: "Picked by ChooLink",
  },
];

const events: OrderEventDto[] = [
  { event: "CREATED", actor: "CUSTOMER", note: null, at: "2026-03-10T09:00:00Z" },
  { event: "AWAITING_ACCEPTANCE", actor: "SYSTEM", note: null, at: "2026-03-10T09:01:00Z" },
  { event: "ACCEPTED", actor: "VENDOR", note: null, at: "2026-03-10T09:04:00Z" },
  { event: "PREPARING", actor: "VENDOR", note: "About 20 minutes", at: "2026-03-10T09:05:00Z" },
];

const images: ImageDto[] = [
  { id: "i1", url: null, cardUrl: null, sortOrder: 0 },
  { id: "i2", url: null, cardUrl: null, sortOrder: 1 },
];

type Row = { id: string; code: string; vendor: string; total: string; status: string };
const rows: Row[] = [
  { id: "1", code: "CL-4821", vendor: "Auntie Ama's Kitchen", total: "90.00", status: "PREPARING" },
  { id: "2", code: "CL-4820", vendor: "Chop Bar 233", total: "45.50", status: "COMPLETED" },
  { id: "3", code: "CL-4819", vendor: "Auntie Ama's Kitchen", total: "30.00", status: "CANCELLED" },
];
const columns: Column<Row>[] = [
  { key: "code", header: "Order", cell: (r) => r.code },
  { key: "vendor", header: "Vendor", cell: (r) => r.vendor },
  { key: "total", header: "Total", align: "right", cell: (r) => <Price value={r.total} /> },
  { key: "status", header: "Status", cell: (r) => <StatusBadge kind="order" status={r.status} /> },
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2
        id={id}
        className="border-b border-line pb-2 text-[20px] leading-[26px] font-bold text-navy"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-[13px] leading-[18px] font-semibold text-ink-muted">{label}</h3>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

export function Gallery() {
  const [surface, setSurface] = useState<"canvas" | "white">("canvas");
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [typedConfirm, setTypedConfirm] = useState(false);
  const [otp, setOtp] = useState("");
  const [qty, setQty] = useState(2);
  const [mode, setMode] = useState("pickup");
  const [pay, setPay] = useState("self");
  const [on, setOn] = useState(true);
  const [checked, setChecked] = useState(false);
  const [category, setCategory] = useState("all");
  const [tab, setTab] = useState("new");
  const [region, setRegion] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  const [uploaded, setUploaded] = useState(images);
  const [loadingBtn, setLoadingBtn] = useState(false);

  const [deadlines, setDeadlines] = useState<{ expires: string; soon: string } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const now = Date.now();
      setDeadlines({
        expires: new Date(now + 3 * 60 * 1000 + 5000).toISOString(),
        soon: new Date(now + 90 * 1000).toISOString(),
      });
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={cn("min-h-dvh", surface === "white" ? "bg-white" : "bg-canvas")}>
      <ConnectionBanner />
      <MaintenanceBanner message="Payments may be slow tonight while Paystack upgrades. Orders are safe." />
      <main className="mx-auto flex max-w-[1200px] flex-col gap-12 px-4 py-6 md:px-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <Logo />
            <h1 className="text-[24px] leading-[30px] font-bold text-navy md:text-[28px] md:leading-[34px]">
              UI gallery
            </h1>
            <p className="text-[13px] leading-[18px] font-medium text-ink-muted">
              Development only. Every component in every state, on canvas or white.
            </p>
          </div>
          <div role="group" aria-label="Page background" className="flex gap-2">
            <CategoryChip selected={surface === "canvas"} onClick={() => setSurface("canvas")}>
              Canvas
            </CategoryChip>
            <CategoryChip selected={surface === "white"} onClick={() => setSurface("white")}>
              White
            </CategoryChip>
          </div>
        </header>

        <Section id="example" title="Example view: one gold action">
          <Card className="flex flex-col gap-4 p-4 md:max-w-md">
            <SectionHeader title="Your order" subtitle="Auntie Ama's Kitchen" />
            <div className="flex items-center justify-between">
              <span>2 items</span>
              <Price value="90.00" size="detail" />
            </div>
            <Button variant="primary" fullWidth size="lg">
              Pay GH₵90.00
            </Button>
            <Button variant="outline" fullWidth>
              Pay for Me
            </Button>
            <Button variant="ghost" fullWidth>
              Keep browsing
            </Button>
          </Card>
        </Section>

        <Section id="buttons" title="Buttons">
          <Row label="Variants">
            <Button>Add to order</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Reject order</Button>
            <Button variant="link">Link style</Button>
          </Row>
          <Row label="Sizes">
            <Button size="sm">Small 36</Button>
            <Button size="md">Medium 44</Button>
            <Button size="lg">Large 52</Button>
          </Row>
          <Row label="States">
            <Button disabled>Disabled</Button>
            <Button
              loading={loadingBtn}
              onClick={() => {
                setLoadingBtn(true);
                setTimeout(() => setLoadingBtn(false), 2000);
              }}
            >
              Click: keeps its width
            </Button>
            <Button loading loadingLabel="Placing order…">
              Place order
            </Button>
          </Row>
          <Row label="Icon buttons (44px minimum)">
            <IconButton label="Notifications">
              <Bell size={20} strokeWidth={1.75} aria-hidden />
            </IconButton>
            <IconButton label="Save" variant="outline">
              <Heart size={20} strokeWidth={1.75} aria-hidden />
            </IconButton>
            <IconButton label="Add" variant="gold" round>
              <ShoppingBag size={20} strokeWidth={1.75} aria-hidden />
            </IconButton>
            <IconButton label="Search" variant="navy">
              <Search size={20} strokeWidth={1.75} aria-hidden />
            </IconButton>
            <IconButton label="Disabled" disabled>
              <Bell size={20} strokeWidth={1.75} aria-hidden />
            </IconButton>
            <Spinner />
          </Row>
        </Section>

        <Section id="forms" title="Form controls">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <FormField label="Full name" help="As on your Ghana Card.">
              {(c) => <Input {...c} placeholder="Ama Mensah" />}
            </FormField>
            <FormField label="Email" hint="(optional)" error="Enter a valid email address.">
              {(c) => <Input {...c} defaultValue="ama@" />}
            </FormField>
            <FormField label="Disabled">
              {(c) => <Input {...c} disabled defaultValue="Locked" />}
            </FormField>
            <FormField label="Phone number" help="We will text a code to this number.">
              {(c) => <PhoneInput {...c} />}
            </FormField>
            <FormField label="Price">{(c) => <MoneyInput {...c} defaultValue="45.50" />}</FormField>
            <FormField label="Region" error="Choose a region.">
              {(c) => (
                <Select
                  {...c}
                  value={region}
                  onValueChange={setRegion}
                  options={[
                    { value: "greater-accra", label: "Greater Accra" },
                    { value: "ashanti", label: "Ashanti" },
                    { value: "western", label: "Western" },
                  ]}
                  aria-invalid
                />
              )}
            </FormField>
            <FormField label="Note to the vendor" className="md:col-span-2">
              {(c) => <Textarea {...c} placeholder="No pepper, please." />}
            </FormField>
            <FormField label="6-digit code">
              {(c) => (
                <OtpInput
                  id={c.id}
                  aria-describedby={c["aria-describedby"]}
                  value={otp}
                  onChange={setOtp}
                  onComplete={() => toast.info("Code entered")}
                />
              )}
            </FormField>
            <FormField label="6-digit code, error" error="That code is not right.">
              {(c) => (
                <OtpInput
                  id={c.id}
                  aria-describedby={c["aria-describedby"]}
                  value="123"
                  onChange={() => {}}
                  invalid
                />
              )}
            </FormField>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Row label="Checkbox, switch, stepper">
              <Checkbox
                checked={checked}
                onCheckedChange={setChecked}
                description="Only if you agree for your number to be shared."
              >
                Share my contact
              </Checkbox>
              <Switch checked={on} onCheckedChange={setOn} aria-label="Accepting orders" />
              <Switch checked={false} disabled aria-label="Disabled switch" />
              <QuantityStepper value={qty} onChange={setQty} max={5} label="Jollof rice" />
            </Row>
            <RadioCardGroup
              label="Pickup or delivery"
              columns={2}
              value={mode}
              onValueChange={setMode}
              options={[
                {
                  value: "pickup",
                  label: "Pickup",
                  description: "Ready in about 20 min",
                  icon: <Store size={20} strokeWidth={1.75} aria-hidden />,
                },
                {
                  value: "delivery",
                  label: "Delivery",
                  description: "Fee shown at checkout",
                  icon: <Bike size={20} strokeWidth={1.75} aria-hidden />,
                },
              ]}
            />
            <RadioCardGroup
              label="Who pays"
              value={pay}
              onValueChange={setPay}
              options={[
                { value: "self", label: "I will pay" },
                {
                  value: "pfm",
                  label: "Pay for Me",
                  description: "YƐ Me CHOO…!: send a link to someone",
                },
                { value: "off", label: "Not available", disabled: true },
              ]}
            />
          </div>
        </Section>

        <Section id="badges" title="Badges, avatars, cards">
          <Row label="Tones">
            <Badge tone="success">Success</Badge>
            <Badge tone="warning">Warning</Badge>
            <Badge tone="danger">Danger</Badge>
            <Badge tone="info">Info</Badge>
            <Badge tone="neutral">Neutral</Badge>
            <Badge tone="gold">Picked by ChooLink</Badge>
          </Row>
          {(Object.keys(STATUS_TABLES) as StatusKind[]).map((kind) => (
            <Row key={kind} label={`StatusBadge: ${kind}`}>
              {Object.keys(STATUS_TABLES[kind]).map((status) => (
                <StatusBadge key={status} kind={kind} status={status} />
              ))}
            </Row>
          ))}
          <Row label="Avatars">
            <Avatar name="Ama Mensah" size="sm" />
            <Avatar name="Kofi Boateng" />
            <Avatar name="Efua" size="lg" />
            <Avatar name="Auntie Ama's Kitchen" size="xl" />
          </Row>
          <Row label="Price">
            <Price value="45.00" size="card" />
            <Price value="1250.5" size="detail" />
            <Price value="oops" />
          </Row>
          <Separator />
        </Section>

        <Section id="overlays" title="Overlays, menus and feedback">
          <Row label="Dialog, sheet, confirmations">
            <Button variant="outline" onClick={() => setDialog(true)}>
              Dialog
            </Button>
            <Button variant="outline" onClick={() => setSheet(true)}>
              Sheet
            </Button>
            <Button variant="outline" onClick={() => setConfirm(true)}>
              Confirm
            </Button>
            <Button variant="danger" onClick={() => setTypedConfirm(true)}>
              Typed confirmation
            </Button>
          </Row>
          <Row label="Menu, popover, tooltip, toasts">
            <DropdownMenu
              trigger={
                <IconButton label="More actions" variant="outline">
                  <MoreHorizontal size={20} strokeWidth={1.75} aria-hidden />
                </IconButton>
              }
              items={[
                {
                  label: "Edit",
                  icon: <Pencil size={18} strokeWidth={1.75} aria-hidden />,
                  onSelect: () => toast.info("Edit"),
                },
                { type: "separator" },
                {
                  label: "Delete",
                  icon: <Trash2 size={18} strokeWidth={1.75} aria-hidden />,
                  destructive: true,
                  onSelect: () => toast.info("Delete"),
                },
              ]}
            />
            <Popover
              label="Delivery fee details"
              trigger={<Button variant="outline">Popover</Button>}
            >
              <p className="font-semibold text-navy">Delivery fee</p>
              <p className="text-ink-muted">Set by the vendor for each area.</p>
            </Popover>
            <Tooltip content="Only shown on hover or focus">
              <Button variant="outline">Tooltip</Button>
            </Tooltip>
            <Button
              variant="outline"
              onClick={() => toast.success("Your order is confirmed. Enjoy your chop!")}
            >
              Success toast
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                toast.error(
                  new ApiError({
                    status: 409,
                    code: "CHL_E0501",
                    key: "store_closed",
                    message: "x",
                  }),
                )
              }
            >
              Error toast
            </Button>
          </Row>
          <Tabs
            label="Orders"
            value={tab}
            onValueChange={setTab}
            items={[
              {
                value: "new",
                label: "New",
                badge: <Badge tone="gold">3</Badge>,
                content: <p>New orders list.</p>,
              },
              { value: "active", label: "Active", content: <p>Active orders list.</p> },
              { value: "history", label: "History", content: <p>History table.</p> },
            ]}
          />
        </Section>

        <Section id="states" title="Loading, empty and error states">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-6">
              <Cloche label="Confirming your payment…" size="lg" />
            </Card>
            <Card>
              <EmptyState
                title="No orders yet"
                description="When you order, it will show up here."
                action={<Button variant="outline">Explore meals</Button>}
              />
            </Card>
            <Card>
              <ErrorState
                error={
                  new ApiError({
                    status: 503,
                    code: "CHL_E0017",
                    key: "service_unavailable",
                    message: "x",
                    requestId: "7f3c9d12",
                  })
                }
                onRetry={() => toast.info("Retrying")}
              />
            </Card>
            <Card className="flex flex-col gap-3 p-4">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </Card>
          </div>
          <div className="grid max-w-md gap-4">
            <Pagination meta={{ page, totalPages: 4, total: 80 }} onPageChange={setPage} />
          </div>
        </Section>

        <Section id="data" title="Data table">
          <DataTable
            caption="Recent orders"
            columns={columns}
            rows={rows}
            getRowId={(r) => r.id}
            onRowClick={(r) => toast.info(`Open ${r.code}`)}
          />
          <DataTable
            caption="Loading orders"
            columns={columns}
            rows={[]}
            getRowId={(r) => r.id}
            loading
          />
          <DataTable
            caption="No orders"
            columns={columns}
            rows={[]}
            getRowId={(r) => r.id}
            empty={
              <Card>
                <EmptyState title="Nothing here" description="No orders match these filters." />
              </Card>
            }
          />
        </Section>

        <Section id="food" title="Food and vendor cards">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-6">
            {meals.map(({ title, meal }) => (
              <div key={meal.id} className="flex flex-col gap-1">
                <p className="text-[11px] leading-4 font-semibold text-ink-muted">{title}</p>
                <FoodCard meal={meal} quickAdd={(m) => toast.success(`${m.name} added`)} />
              </div>
            ))}
            <FoodCardSkeleton />
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {vendors.map((v) => (
              <VendorCard key={v.id} vendor={v} />
            ))}
          </div>
          <SectionHeader title="Categories" seeAllHref="/" />
          <HorizontalScroller label="Categories">
            {[
              "all",
              "rice",
              "soups",
              "snacks",
              "drinks",
              "breakfast",
              "grills",
              "desserts",
              "vegetarian",
              "local",
              "fast food",
            ].map((c) => (
              <CategoryChip key={c} selected={category === c} onClick={() => setCategory(c)}>
                {c === "all" ? "All" : c.charAt(0).toUpperCase() + c.slice(1)}
              </CategoryChip>
            ))}
          </HorizontalScroller>
          <HorizontalScroller label="Trending meals">
            {meals.map(({ meal }) => (
              <FoodCard
                key={meal.id}
                meal={{ ...meal, id: `s-${meal.id}` }}
                className="w-40 shrink-0 md:w-52"
              />
            ))}
          </HorizontalScroller>
        </Section>

        <Section id="orders" title="Order and money components">
          <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-4">
            <StatCard label="Gross sales" value="GH₵1,250.00" caption="Today" />
            <StatCard label="Net earnings" value="GH₵1,087.50" caption="Last 30 days" />
            <StatCard label="Orders" value="42" caption="This week" />
            <StatCard label="Loading" loading caption="Today" />
          </div>
          <Row label="Countdown (server timestamps)">
            {deadlines ? (
              <>
                <CountdownPill until={deadlines.expires} purpose="to accept this order" />
                <CountdownPill until={deadlines.soon} purpose="before this link expires" />
              </>
            ) : null}
            <CountdownPill until="2020-01-01T00:00:00Z" purpose="to accept this order" />
          </Row>
          <div className="grid gap-6 md:grid-cols-2">
            <HandoverCode code="482915" />
            <OrderTimeline events={events} />
          </div>
        </Section>

        <Section id="uploads" title="Sharing, uploads and banners">
          <div className="grid gap-6 md:grid-cols-2">
            <ShareLinkCard
              title="Send your Pay for Me link"
              url="https://choolink.example/pay/Xk3p9QmT7aLw"
              message="Please pay for my meal on ChooLink (YƐ Me CHOO…!)."
            />
            <ImageUploader
              label="Meal photos"
              images={uploaded}
              uploadPath="vendor/meals/00000000-0000-0000-0000-000000000000/images"
              onUploaded={() => toast.info("Uploaded")}
              onRemove={(image) => setUploaded((list) => list.filter((i) => i.id !== image.id))}
              onReorder={(ids) =>
                setUploaded((list) => ids.map((id) => list.find((i) => i.id === id) as ImageDto))
              }
            />
          </div>
        </Section>
      </main>

      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        title="Start a new order from Chop Bar 233?"
        description="Your current order from Auntie Ama's Kitchen will be cleared."
        footer={
          <>
            <Button variant="outline" onClick={() => setDialog(false)}>
              Keep my order
            </Button>
            <Button onClick={() => setDialog(false)}>Start new order</Button>
          </>
        }
      />
      <Sheet
        open={sheet}
        onOpenChange={setSheet}
        title="Jollof rice with chicken"
        description="Choose your extras."
        footer={
          <Button fullWidth size="lg" onClick={() => setSheet(false)}>
            Add to order · GH₵45.00
          </Button>
        }
      >
        <div className="flex flex-col gap-4 py-2">
          <Checkbox>Extra chicken (+GH₵15.00)</Checkbox>
          <Checkbox>Fried plantain (+GH₵5.00)</Checkbox>
          <Checkbox>Shito (+GH₵3.00)</Checkbox>
          <QuantityStepper value={qty} onChange={setQty} label="Jollof rice" />
          <p className="text-ink-muted">Swipe down on the handle to close on a phone.</p>
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Cancel this order?"
        description="The vendor has not accepted it yet, so you will be refunded."
        confirmLabel="Cancel order"
        onConfirm={() => setConfirm(false)}
      />
      <ConfirmDialog
        open={typedConfirm}
        onOpenChange={setTypedConfirm}
        title="Remove this vendor?"
        description="This cannot be undone."
        confirmLabel="Remove vendor"
        destructive
        typedConfirmation="CL-4821"
        onConfirm={() => setTypedConfirm(false)}
      />
    </div>
  );
}
