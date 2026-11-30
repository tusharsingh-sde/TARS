import { Check, RefreshCw, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { formatRupees, type ApprovalWithSummary } from "../types/tars";

interface ApprovalsViewProps {
  approvals: ApprovalWithSummary[];
  busy: boolean;
  onRefresh: () => void;
  onDecide: (requestId: string, approved: boolean) => void;
}

export function ApprovalsView({
  approvals,
  busy,
  onRefresh,
  onDecide,
}: ApprovalsViewProps) {
  const pendingCount = approvals.filter((a) => a.approval.status === "PENDING").length;

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Manager Approvals</h2>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {pendingCount} pending {pendingCount === 1 ? "breach" : "breaches"} requiring sign-off
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-full border border-[var(--border-subtle)] p-2 text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
          aria-label="Refresh approvals"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto pr-0.5">
        {approvals.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] text-center">
            <ShieldCheck className="mb-2 h-5 w-5 text-emerald-400" />
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              All clear — no rule breaches
            </p>
            <p className="mt-1 max-w-[240px] text-[11px] text-[var(--text-agentic)]">
              Credit limit or discount cap violations lock here until a sales manager decides.
            </p>
          </div>
        ) : (
          approvals.map((item) => {
            const { approval } = item;
            const isPending = approval.status === "PENDING";

            return (
              <div
                key={approval.request_id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold">{item.outlet_name}</p>
                    <p className="font-mono-num mt-0.5 text-[10px] text-[var(--text-secondary)]">
                      {approval.request_id} · {approval.order_id}
                    </p>
                  </div>
                  <span className="font-mono-num text-sm font-bold">
                    {formatRupees(item.order_total_paise)}
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-1 font-mono-num text-[10px] font-medium text-amber-400">
                    <ShieldAlert className="h-3 w-3" />
                    {approval.reason_code}
                  </span>

                  {!isPending && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        approval.status === "APPROVED"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      {approval.status}
                    </span>
                  )}
                </div>

                {isPending ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onDecide(approval.request_id, false)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 py-2 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20 active:scale-95 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onDecide(approval.request_id, true)}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2 text-xs font-semibold text-black transition hover:bg-emerald-400 active:scale-95 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve
                    </button>
                  </div>
                ) : (
                  approval.decided_by && (
                    <p className="mt-2 text-[10px] text-[var(--text-agentic)]">
                      Decided by {approval.decided_by}
                    </p>
                  )
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
