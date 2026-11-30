import { useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  Minus,
  Plus,
  PlusCircle,
  ShieldAlert,
  Trash2,
  UserCheck,
  Volume2,
} from "lucide-react";
import {
  formatRupees,
  type InvoiceDTO,
  type OrderDTO,
  type SkuDTO,
} from "../types/tars";

interface EditableOrderCardProps {
  order: OrderDTO;
  skus: SkuDTO[];
  orderedBy: string;
  onOrderedByChange: (val: string) => void;
  breachReason: string | null;
  readBackSummary: string | null;
  invoice: InvoiceDTO | null;
  busy: boolean;
  onUpdateQty: (skuId: string, newQty: number) => void;
  onAddSkuManual: (sku: SkuDTO) => void;
  onVerifyAndPrepareConfirm: () => void;
  onSendForApproval: () => void;
  onConfirmCommit: () => void;
}

export function EditableOrderCard({
  order,
  skus,
  orderedBy,
  onOrderedByChange,
  breachReason,
  readBackSummary,
  invoice,
  busy,
  onUpdateQty,
  onAddSkuManual,
  onVerifyAndPrepareConfirm,
  onSendForApproval,
  onConfirmCommit,
}: EditableOrderCardProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const skuMap = new Map(skus.map((s) => [s.sku_id, s]));

  const filteredSkus = skus
    .filter((s) => {
      if (!searchQuery.trim()) return s.stock_units > 0;
      const q = searchQuery.toLowerCase();
      return (
        s.brand.toLowerCase().includes(q) ||
        s.product.toLowerCase().includes(q) ||
        s.pack_size.toLowerCase().includes(q) ||
        s.aliases.some((a) => a.includes(q))
      );
    })
    .slice(0, 6);

  const statusBadge = () => {
    switch (order.status) {
      case "COMMITTED":
        return (
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400">
            COMMITTED
          </span>
        );
      case "PENDING_APPROVAL":
        return (
          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-400">
            PENDING APPROVAL
          </span>
        );
      case "CONFIRMING":
        return (
          <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-400">
            CONFIRMING
          </span>
        );
      default:
        return (
          <span className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            EDITABLE DRAFT
          </span>
        );
    }
  };

  const isLockedFinal = order.status === "COMMITTED" || order.status === "REJECTED";

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.24, ease: "easeOut" }}
      className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5"
    >
      {/* Card Header */}
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="font-mono-num text-[11px] text-[var(--text-secondary)]">
            {order.order_id}
          </span>
          {statusBadge()}
        </div>
        {!isLockedFinal && (
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
          >
            <PlusCircle className="h-3 w-3" />
            Add item
          </button>
        )}
      </div>

      {/* Quick Catalog Picker (for pronunciation fixes / manual additions) */}
      {pickerOpen && !isLockedFinal && (
        <div className="mb-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search brand, product, pack..."
            className="mb-2 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--text-primary)]"
          />
          <div className="max-h-32 space-y-1 overflow-y-auto">
            {filteredSkus.map((sku) => (
              <button
                key={sku.sku_id}
                type="button"
                onClick={() => {
                  onAddSkuManual(sku);
                  setPickerOpen(false);
                  setSearchQuery("");
                }}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-[var(--bg-card)]"
              >
                <span className="truncate font-medium">
                  {sku.brand} {sku.product} · {sku.pack_size}
                </span>
                <span className="font-mono-num ml-2 shrink-0 text-[11px] text-[var(--text-secondary)]">
                  {formatRupees(sku.base_price_paise)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Line Items */}
      <div className="max-h-[168px] space-y-2 overflow-y-auto pr-0.5">
        {order.lines.length === 0 ? (
          <p className="py-4 text-center text-xs text-[var(--text-secondary)]">
            No items captured yet. Hold mic or tap “Add item”.
          </p>
        ) : (
          order.lines.map((line) => {
            const sku = skuMap.get(line.sku_id);
            const title = sku
              ? `${sku.brand} ${sku.product}`
              : line.sku_id;
            const sub = sku
              ? `${sku.pack_size} · ${sku.unit}`
              : `${line.quantity} units`;
            const discountPct = line.discount_bps / 100;

            return (
              <div
                key={line.sku_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{title}</p>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <span>{sub}</span>
                    {discountPct > 0 && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.2 font-mono-num text-[10px] text-emerald-400">
                        -{discountPct}% scheme
                      </span>
                    )}
                  </div>
                </div>

                {/* Editable Quantity Steppers */}
                {!isLockedFinal ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateQty(line.sku_id, line.quantity - 1)}
                      className="flex h-6 w-6 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)] transition active:scale-95"
                      aria-label="Decrease quantity"
                    >
                      {line.quantity === 1 ? (
                        <Trash2 className="h-3 w-3 text-rose-400" />
                      ) : (
                        <Minus className="h-3 w-3" />
                      )}
                    </button>
                    <span className="font-mono-num w-6 text-center text-xs font-semibold">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateQty(line.sku_id, line.quantity + 1)}
                      className="flex h-6 w-6 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)] transition active:scale-95"
                      aria-label="Increase quantity"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                    ×{line.quantity}
                  </span>
                )}

                <div className="font-mono-num w-16 text-right text-xs font-semibold">
                  {formatRupees(line.line_total_paise)}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Optional Multi-Owner Shift Field */}
      <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5">
        <UserCheck className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
        <input
          type="text"
          disabled={isLockedFinal}
          value={orderedBy}
          onChange={(e) => onOrderedByChange(e.target.value)}
          placeholder="Order given by (optional, e.g. Bade Bhaiya)"
          className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-agentic)] outline-none"
        />
      </div>

      {/* Breach Warning Banner */}
      {breachReason && order.status !== "COMMITTED" && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-300">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold">{breachReason}</p>
            <p className="opacity-85">
              {order.status === "PENDING_APPROVAL"
                ? "Locked in Manager Queue. Approve in Approvals tab to continue."
                : "Requires sales manager sign-off before booking."}
            </p>
          </div>
        </div>
      )}

      {/* Read-back Gate Prompt */}
      {order.status === "CONFIRMING" && readBackSummary && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-300">
          <Volume2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
          <p className="leading-relaxed">{readBackSummary}</p>
        </div>
      )}

      {/* Committed Invoice Stamp */}
      {invoice && order.status === "COMMITTED" && (
        <div className="mt-2.5 flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          <div className="flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>Invoice {invoice.invoice_id}</span>
          </div>
          <span className="font-mono-num font-semibold">
            {formatRupees(invoice.total_paise)}
          </span>
        </div>
      )}

      {/* Footer Total + Primary Action */}
      {order.lines.length > 0 && !isLockedFinal && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-2.5">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              Grand Total
            </p>
            <p className="font-mono-num text-base font-bold">
              {formatRupees(order.total_paise)}
            </p>
          </div>

          {order.status === "PENDING_APPROVAL" ? (
            <span className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300">
              Awaiting Manager...
            </span>
          ) : breachReason ? (
            <button
              type="button"
              disabled={busy}
              onClick={onSendForApproval}
              className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-black transition hover:bg-amber-400 active:scale-95 disabled:opacity-50"
            >
              Send for Approval
            </button>
          ) : order.status === "CONFIRMING" ? (
            <button
              type="button"
              disabled={busy}
              onClick={onConfirmCommit}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-black transition hover:bg-emerald-400 active:scale-95 disabled:opacity-50"
            >
              Confirm & Book
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onVerifyAndPrepareConfirm}
              className="rounded-xl bg-[var(--text-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--bg-app)] transition active:scale-95 disabled:opacity-50"
            >
              Save & Verify Rules
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}
