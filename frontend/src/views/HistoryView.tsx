import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Clock, FileText, RotateCw, Store, UserCheck } from "lucide-react";
import { formatRupees, type OrderHistoryRecord } from "../types/tars";

interface HistoryViewProps {
  history: OrderHistoryRecord[];
  onRefresh?: () => void;
}

type FilterMode = "all" | "committed" | "pending" | "today";

function formatDateTime(iso: string): { dateLabel: string; timeLabel: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { dateLabel: iso, timeLabel: "" };
  }
  return {
    dateLabel: d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
    timeLabel: d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }),
  };
}

export function HistoryView({ history, onRefresh }: HistoryViewProps) {
  const [filter, setFilter] = useState<FilterMode>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const todayStr = useMemo(() => new Date().toDateString(), []);
  const filtered = history.filter((item) => {
    if (filter === "committed") return item.status === "COMMITTED";
    if (filter === "pending") return item.status === "PENDING_APPROVAL";
    if (filter === "today") return new Date(item.timestamp).toDateString() === todayStr;
    return true;
  });

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Order History</h2>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {history.length} recorded {history.length === 1 ? "order" : "orders"}
          </p>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
          >
            <RotateCw className="h-3 w-3" />
            <span>Sync</span>
          </button>
        )}
      </div>

      {/* Filter Pills */}
      <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ["all", "All"],
            ["today", "Today"],
            ["committed", "Committed"],
            ["pending", "Pending"],
          ] as Array<[FilterMode, string]>
        ).map(([id, label]) => {
          const active = filter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                active
                  ? "border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-app)]"
                  : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* History List */}
      <div className="flex-1 space-y-2.5 overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <div className="flex h-52 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] text-center">
            <FileText className="mb-2 h-5 w-5 text-[var(--text-agentic)]" />
            <p className="text-xs font-medium text-[var(--text-secondary)]">No orders here yet</p>
            <p className="mt-0.5 text-[11px] text-[var(--text-agentic)]">
              Committed and pending orders appear with shop & shift details.
            </p>
          </div>
        ) : (
          filtered.map((entry) => {
            const isOpen = expandedId === entry.order_id;
            const { dateLabel, timeLabel } = formatDateTime(entry.timestamp);
            const statusStyle =
              entry.status === "COMMITTED"
                ? "bg-emerald-500/15 text-emerald-400"
                : entry.status === "PENDING_APPROVAL"
                  ? "bg-amber-500/15 text-amber-400"
                  : "bg-rose-500/15 text-rose-400";

            return (
              <div
                key={`${entry.order_id}-${entry.timestamp}`}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : entry.order_id)}
                  className="w-full text-left"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Store className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                        <p className="truncate text-xs font-semibold">{entry.outlet_name}</p>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {dateLabel} · {timeLabel}
                        </span>
                      </div>

                      {entry.ordered_by && (
                        <div className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          <UserCheck className="h-3 w-3" />
                          <span>Taken from: {entry.ordered_by}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1">
                      <span className="font-mono-num text-xs font-bold">
                        {formatRupees(entry.total_paise)}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusStyle}`}>
                        {entry.status}
                      </span>
                      <span className="mt-0.5 text-[var(--text-agentic)]">
                        {isOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </div>
                  </div>
                </button>

                {isOpen && (
                  <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2.5">
                    <div className="mb-2 flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                      <span className="font-mono-num">{entry.order_id}</span>
                      {entry.invoice_id && (
                        <span className="font-mono-num text-emerald-400">{entry.invoice_id}</span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {entry.lines.map((line) => (
                        <div
                          key={line.sku_id}
                          className="flex items-center justify-between text-[11px]"
                        >
                          <span className="truncate pr-2 text-[var(--text-secondary)]">
                            {line.quantity} {line.unit} × {line.label}
                          </span>
                          <span className="font-mono-num shrink-0 font-medium">
                            {formatRupees(line.line_total_paise)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
