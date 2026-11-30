import { useState } from "react";
import { Activity, ChevronDown, ChevronUp } from "lucide-react";
import type { TraceEntry } from "../types/tars";

interface TraceViewProps {
  traces: TraceEntry[];
  backendOnline: boolean;
}

export function TraceView({ traces, backendOnline }: TraceViewProps) {
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const ordered = [...traces].reverse();
  const blockedCount = traces.filter((t) => t.status === "BLOCKED").length;
  const sortedLatencies = traces.map((t) => t.latency_ms).sort((a, b) => a - b);
  const medianLatency =
    sortedLatencies.length > 0
      ? sortedLatencies[Math.floor(sortedLatencies.length / 2)]
      : 0;

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Rules Firewall Trace</h2>
          <p className="text-[11px] text-[var(--text-secondary)]">
            LLM proposes · Deterministic Python rules decide
          </p>
        </div>
        <span
          className={`flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[10px] font-medium ${
            backendOnline ? "text-emerald-400" : "text-[var(--text-secondary)]"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              backendOnline ? "bg-emerald-400" : "bg-zinc-500"
            }`}
          />
          {backendOnline ? "SSE Live" : "Sandbox"}
        </span>
      </div>

      {/* Compact KPI Bar */}
      <div className="mb-3 grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-2">
          <p className="text-[10px] text-[var(--text-secondary)]">Tool Calls</p>
          <p className="font-mono-num text-sm font-bold">{traces.length}</p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-2">
          <p className="text-[10px] text-[var(--text-secondary)]">Median</p>
          <p className="font-mono-num text-sm font-bold">{medianLatency}ms</p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-2">
          <p className="text-[10px] text-[var(--text-secondary)]">Blocked</p>
          <p className="font-mono-num text-sm font-bold text-amber-400">{blockedCount}</p>
        </div>
      </div>

      {/* Live Tool Trace Feed */}
      <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
        {ordered.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] text-center">
            <Activity className="mb-2 h-5 w-5 text-[var(--text-agentic)]" />
            <p className="text-xs font-medium text-[var(--text-secondary)]">No tool traces yet</p>
            <p className="mt-0.5 text-[11px] text-[var(--text-agentic)]">
              Every outlet match, rule check, and ERP commit is audited here.
            </p>
          </div>
        ) : (
          ordered.map((entry) => {
            const isOpen = expandedId === entry.event_id;
            const badgeClass =
              entry.status === "OK"
                ? "bg-emerald-500/15 text-emerald-400"
                : entry.status === "BLOCKED"
                  ? "bg-amber-500/15 text-amber-400"
                  : "bg-rose-500/15 text-rose-400";

            return (
              <div
                key={entry.event_id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : entry.event_id)}
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num truncate text-xs font-medium">
                        {entry.tool_name}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 font-mono-num text-[9px] font-semibold ${badgeClass}`}>
                        {entry.status}
                      </span>
                    </div>
                    {entry.order_id && (
                      <p className="font-mono-num mt-0.5 text-[10px] text-[var(--text-agentic)]">
                        {entry.order_id}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <span className="font-mono-num text-[11px]">{entry.latency_ms}ms</span>
                    {isOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </div>
                </button>

                {isOpen && (
                  <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2 font-mono-num text-[10px] leading-relaxed text-[var(--text-secondary)]">
                    {JSON.stringify(
                      { input: entry.input_payload, output: entry.output_payload },
                      null,
                      2,
                    )}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
