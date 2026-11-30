import { useEffect, useState } from "react";
import { AnimatePresence } from "framer-motion";
import {
  Activity,
  ChevronDown,
  History,
  Mic,
  Moon,
  RotateCcw,
  ShieldAlert,
  Store,
  Sun,
} from "lucide-react";
import { AgenticChecklist } from "./components/AgenticChecklist";
import { EditableOrderCard } from "./components/EditableOrderCard";
import { HoldToTalkDock } from "./components/HoldToTalkDock";
import { SymbioteBlob } from "./components/SymbioteBlob";
import { useTarsSession } from "./hooks/useTarsSession";
import { formatRupees, type TabId } from "./types/tars";
import { ApprovalsView } from "./views/ApprovalsView";
import { HistoryView } from "./views/HistoryView";
import { TraceView } from "./views/TraceView";

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>("order");
  const [outletMenuOpen, setOutletMenuOpen] = useState(false);

  const tars = useTarsSession();

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", darkMode ? "#000000" : "#ffffff");
  }, [darkMode]);

  const showChecklist =
    tars.isHoldingMic ||
    tars.isParsing ||
    (!tars.activeOrder && tars.agenticSteps.length > 0);
  const showOrderCard = Boolean(tars.activeOrder) && !tars.isHoldingMic && !tars.isParsing;

  const creditPct = tars.activeOutlet
    ? Math.min(
        100,
        Math.round(
          ((tars.activeOutlet.outstanding_paise + (tars.activeOrder?.total_paise ?? 0)) /
            Math.max(1, tars.activeOutlet.credit_limit_paise)) *
            100,
        ),
      )
    : 0;

  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-[var(--bg-app)] transition-colors duration-300 sm:p-4">
      {/* Mobile-First Frame (full bleed on phones, sleek 430px device shell on desktop) */}
      <div className="relative flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-[var(--bg-card)] transition-colors duration-300 sm:h-[850px] sm:rounded-[34px] sm:border sm:border-[var(--border-subtle)]">
        {/* Top Utility Header */}
        <header className="relative z-20 flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-sm font-bold tracking-[0.18em]">TARS</span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                tars.backendOnline ? "bg-emerald-400" : "bg-zinc-500"
              }`}
              title={tars.backendOnline ? "Connected to FastAPI backend" : "Portfolio Sandbox mode"}
            />
          </div>

          <div className="flex items-center gap-1.5">
            {/* Active Shop Pill */}
            <button
              type="button"
              onClick={() => setOutletMenuOpen((v) => !v)}
              className="flex max-w-[185px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium transition hover:border-[var(--text-primary)]"
            >
              <Store className="h-3 w-3 shrink-0 text-[var(--text-secondary)]" />
              <span className="truncate">
                {tars.activeOutlet ? tars.activeOutlet.name : "Select Shop"}
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-secondary)]" />
            </button>

            <button
              type="button"
              onClick={() => void tars.resetDemoDb()}
              className="rounded-full border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              aria-label="Reset demo"
              title="Reset demo session"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="rounded-full border border-[var(--border-subtle)] p-1.5 text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)]"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Outlet & Credit Headroom Dropdown */}
          {outletMenuOpen && (
            <div className="absolute left-4 right-4 top-14 z-30 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 shadow-2xl">
              {tars.activeOutlet && (
                <div className="mb-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold">{tars.activeOutlet.name}</span>
                    <span className="font-mono-num text-[10px] text-[var(--text-secondary)]">
                      Route {tars.activeOutlet.route_code}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                    <div
                      className={`h-full transition-all ${
                        creditPct > 100
                          ? "bg-rose-500"
                          : creditPct >= 90
                            ? "bg-amber-400"
                            : "bg-emerald-400"
                      }`}
                      style={{ width: `${Math.min(100, creditPct)}%` }}
                    />
                  </div>
                  <div className="mt-1 flex justify-between font-mono-num text-[10px] text-[var(--text-secondary)]">
                    <span>
                      Used: {formatRupees(tars.activeOutlet.outstanding_paise)}
                    </span>
                    <span>
                      Limit: {formatRupees(tars.activeOutlet.credit_limit_paise)}
                    </span>
                  </div>
                </div>
              )}

              <p className="mb-1.5 px-1 text-[10px] uppercase tracking-wider text-[var(--text-agentic)]">
                Switch Kirana Outlet
              </p>
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {tars.outlets.slice(0, 10).map((o) => {
                  const util = Math.round((o.outstanding_paise / Math.max(1, o.credit_limit_paise)) * 100);
                  return (
                    <button
                      key={o.outlet_id}
                      type="button"
                      onClick={() => {
                        void tars.selectOutletManual(o);
                        setOutletMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-subtle)]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{o.name}</p>
                        <p className="text-[10px] text-[var(--text-secondary)]">
                          {o.locality} · {o.route_code}
                        </p>
                      </div>
                      <span
                        className={`font-mono-num ml-2 shrink-0 text-[10px] ${
                          util >= 90 ? "text-amber-400" : "text-[var(--text-secondary)]"
                        }`}
                      >
                        {util}% credit
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </header>

        {/* Main Screen Area */}
        <main className="flex flex-1 flex-col overflow-hidden px-4 py-3">
          {activeTab === "order" && (
            <div className="flex h-full flex-col justify-between">
              {/* Upper-Center 3D Elastic Membrane Sphere */}
              <div className="flex flex-col items-center justify-center">
                <SymbioteBlob
                  darkMode={darkMode}
                  state={tars.blobState}
                  audioLevel={tars.liveAudioLevel}
                  className={`transition-all duration-500 ease-out ${
                    showOrderCard ? "h-44 w-44" : "h-72 w-72"
                  }`}
                />
              </div>

              {/* Dynamic Middle Area: Agentic Grey Checklist <-> Crystallized Editable Order Card */}
              <div className="my-auto flex w-full flex-col items-center justify-center py-1">
                <AnimatePresence mode="wait">
                  {showChecklist ? (
                    <AgenticChecklist
                      key="checklist"
                      steps={tars.agenticSteps}
                      liveTranscript={tars.liveTranscript}
                    />
                  ) : showOrderCard && tars.activeOrder ? (
                    <EditableOrderCard
                      key="order-card"
                      order={tars.activeOrder}
                      skus={tars.skus}
                      orderedBy={tars.orderedBy}
                      onOrderedByChange={tars.setOrderedBy}
                      breachReason={tars.breachReason}
                      readBackSummary={tars.readBackSummary}
                      invoice={tars.invoice}
                      busy={tars.busy}
                      onUpdateQty={(skuId, qty) => void tars.updateLineQty(skuId, qty)}
                      onAddSkuManual={(sku) => void tars.addSkuManual(sku)}
                      onVerifyAndPrepareConfirm={() => void tars.verifyAndPrepareConfirm()}
                      onSendForApproval={() => void tars.sendForApproval()}
                      onConfirmCommit={() => void tars.confirmCommit()}
                    />
                  ) : (
                    <p
                      key="idle-prompt"
                      className="max-w-[260px] text-center text-xs leading-relaxed text-[var(--text-agentic)]"
                    >
                      Speak naturally in Hinglish, Tanglish, or Marathi.
                      <br />
                      Items appear as you hold, then lock for editing.
                    </p>
                  )}
                </AnimatePresence>
              </div>

              {/* Bottom Hold-to-Talk Control Dock */}
              <HoldToTalkDock
                darkMode={darkMode}
                isHolding={tars.isHoldingMic}
                disabled={tars.busy}
                hasActiveOrder={Boolean(tars.activeOrder)}
                onHoldStart={tars.handleHoldStart}
                onHoldEnd={tars.handleHoldEnd}
                onSubmitText={(txt) => void tars.submitUtterance(txt)}
                onNewOrder={tars.startFreshOrder}
              />
            </div>
          )}

          {activeTab === "history" && (
            <HistoryView
              history={tars.history}
              onRefresh={() => void tars.refreshHistory()}
            />
          )}

          {activeTab === "approvals" && (
            <ApprovalsView
              approvals={tars.approvals}
              busy={tars.busy}
              onRefresh={() => void tars.refreshApprovals()}
              onDecide={(id, ok) => void tars.decideApproval(id, ok)}
            />
          )}

          {activeTab === "trace" && (
            <TraceView traces={tars.traces} backendOnline={tars.backendOnline} />
          )}
        </main>

        {/* Bottom 4-Tab Mobile Navigation */}
        <nav className="grid grid-cols-4 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
          {(
            [
              { id: "order", label: "Order", icon: Mic, badge: 0 },
              { id: "history", label: "History", icon: History, badge: 0 },
              {
                id: "approvals",
                label: "Approvals",
                icon: ShieldAlert,
                badge: tars.pendingApprovalCount,
              },
              { id: "trace", label: "Trace", icon: Activity, badge: 0 },
            ] as const
          ).map(({ id, label, icon: Icon, badge }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`relative flex flex-col items-center gap-1 rounded-xl py-1.5 text-[10px] font-medium transition ${
                  active
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-agentic)] hover:text-[var(--text-secondary)]"
                }`}
              >
                <span className="relative">
                  <Icon className="h-4 w-4" />
                  {badge > 0 && (
                    <span className="font-mono-num absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-black">
                      {badge}
                    </span>
                  )}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
