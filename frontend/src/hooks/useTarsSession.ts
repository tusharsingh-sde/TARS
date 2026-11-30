import { useCallback, useEffect, useRef, useState } from "react";
import type { BlobState } from "../components/SymbioteBlob";
import { useVoicePipeline } from "./useVoicePipeline";
import {
  formatRupees,
  type AgenticStep,
  type ApprovalWithSummary,
  type InvoiceDTO,
  type OrderDTO,
  type OrderHistoryRecord,
  type OrderLineDTO,
  type OutletDTO,
  type SkuDTO,
  type TraceEntry,
} from "../types/tars";

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") || "http://localhost:8000";
const HISTORY_STORAGE_KEY = "tars_order_history_v1";

// Minimal browser SpeechRecognition typing (for zero-config live mic fallback)
interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

// Offline Portfolio Sandbox Seed (exact mirror of backend synthetic data)
const SANDBOX_OUTLETS: OutletDTO[] = [
  {
    outlet_id: "OUT-006",
    name: "Tiwari Provision Store",
    owner_name: "Alok Tiwari",
    locality: "Indira Nagar",
    city: "Lucknow",
    route_code: "R3",
    credit_limit_paise: 3500000,
    outstanding_paise: 950000,
    aliases: ["tiwari ji", "tiwari store", "indira nagar tiwari"],
  },
  {
    outlet_id: "OUT-001",
    name: "Sharma General Store",
    owner_name: "Rameshwar Sharma",
    locality: "Shastri Nagar",
    city: "Meerut",
    route_code: "R1",
    credit_limit_paise: 2500000,
    outstanding_paise: 2325000,
    aliases: ["sharma ji", "sharma general", "sharma store"],
  },
  {
    outlet_id: "OUT-003",
    name: "Verma Provision Mart",
    owner_name: "Suresh Verma",
    locality: "Sector 14",
    city: "Noida",
    route_code: "R1",
    credit_limit_paise: 3000000,
    outstanding_paise: 2850000,
    aliases: ["verma mart", "verma provision"],
  },
];

const SANDBOX_SKUS: SkuDTO[] = [
  {
    sku_id: "SKU-001",
    brand: "Surya Crisp",
    product: "Glucose Biscuit",
    pack_size: "100g",
    unit: "carton",
    mrp_paise: 72000,
    base_price_paise: 64000,
    stock_units: 140,
    aliases: ["surya glucose", "glucose 10 wala", "surya biscuit 100g"],
  },
  {
    sku_id: "SKU-030",
    brand: "Shuddh Khet",
    product: "Chakki Fresh Atta",
    pack_size: "5kg",
    unit: "bag",
    mrp_paise: 26000,
    base_price_paise: 23500,
    stock_units: 95,
    aliases: ["chakki atta", "atta 5 kilo", "khet atta 5kg"],
  },
  {
    sku_id: "SKU-041",
    brand: "Bhoomi Fresh",
    product: "Iodized Crystal Salt",
    pack_size: "1kg",
    unit: "bag",
    mrp_paise: 28000,
    base_price_paise: 24000,
    stock_units: 120,
    aliases: ["bhoomi salt", "namak 1kg", "iodized namak"],
  },
  {
    sku_id: "SKU-009",
    brand: "Swadista",
    product: "Masala Instant Noodles",
    pack_size: "70g",
    unit: "carton",
    mrp_paise: 134400,
    base_price_paise: 118000,
    stock_units: 80,
    aliases: ["swadista noodles", "masala 14 wala"],
  },
];

function loadHistory(): OrderHistoryRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OrderHistoryRecord[]) : [];
  } catch {
    return [];
  }
}

function saveHistory(records: OrderHistoryRecord[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(records.slice(0, 50)));
  } catch {
    // ignore storage quota errors
  }
}

function extractSandboxQty(fragment: string): number {
  const numMatch = fragment.match(/\b(\d+)\b/);
  if (numMatch) return Math.max(1, Math.min(499, Number.parseInt(numMatch[1], 10)));
  const lower = fragment.toLowerCase();
  const wordMap: Record<string, number> = {
    ek: 1, onnu: 1, oru: 1,
    do: 2, rendu: 2, don: 2,
    teen: 3, moonu: 3,
    char: 4, naalu: 4,
    paanch: 5, paach: 5, anju: 5,
    das: 10, daha: 10, pathu: 10,
  };
  for (const [w, val] of Object.entries(wordMap)) {
    if (new RegExp(`\\b${w}\\b`).test(lower)) return val;
  }
  return 1;
}

function computeDiscountBps(skuId: string, qty: number): number {
  if (skuId === "SKU-001" && qty >= 5) return 500;
  if (skuId === "SKU-009" && qty >= 4) return 300;
  return 0;
}

function computeLinePaise(qty: number, unitPricePaise: number, discountBps: number): number {
  return Math.floor((qty * unitPricePaise * (10000 - discountBps)) / 10000);
}

export function useTarsSession() {
  const [backendOnline, setBackendOnline] = useState(false);
  const [sessionId, setSessionId] = useState<string>("sandbox-session");
  const [outlets, setOutlets] = useState<OutletDTO[]>(SANDBOX_OUTLETS);
  const [skus, setSkus] = useState<SkuDTO[]>(SANDBOX_SKUS);

  const [activeOutlet, setActiveOutlet] = useState<OutletDTO | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderDTO | null>(null);
  const [invoice, setInvoice] = useState<InvoiceDTO | null>(null);
  const [orderedBy, setOrderedByState] = useState("");
  const [breachReason, setBreachReason] = useState<string | null>(null);
  const [readBackSummary, setReadBackSummary] = useState<string | null>(null);

  const [isHoldingMic, setIsHoldingMic] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isSimulatedSpeaking, setIsSimulatedSpeaking] = useState(false);
  const [simSpeakAudio, setSimSpeakAudio] = useState(0);
  const [busy, setBusy] = useState(false);

  const [agenticSteps, setAgenticSteps] = useState<AgenticStep[]>([]);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [approvals, setApprovals] = useState<ApprovalWithSummary[]>([]);
  const [traces, setTraces] = useState<TraceEntry[]>([]);
  const [history, setHistory] = useState<OrderHistoryRecord[]>(() => loadHistory());

  const wsRef = useRef<WebSocket | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptBufferRef = useRef<string>("");
  const traceSeqRef = useRef<number>(1);
  const orderSeqRef = useRef<number>(1);
  const invoiceSeqRef = useRef<number>(1);
  const approvalSeqRef = useRef<number>(1);

  const handlePcmChunk = useCallback((pcm16: ArrayBuffer) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(pcm16);
    }
  }, []);

  const voice = useVoicePipeline({ onPcmChunk: handlePcmChunk });

  const pushStep = useCallback((text: string, state: AgenticStep["state"] = "done") => {
    setAgenticSteps((prev) => {
      const settled = prev.map((s) => (s.state === "running" ? { ...s, state: "done" as const } : s));
      return [...settled.slice(-4), { id: `${Date.now()}-${Math.random()}`, text, state }];
    });
  }, []);

  const pushSandboxTrace = useCallback(
    (
      toolName: string,
      input: Record<string, unknown>,
      output: Record<string, unknown>,
      status: TraceEntry["status"],
      orderId: string | null,
    ) => {
      const entry: TraceEntry = {
        event_id: traceSeqRef.current++,
        session_id: sessionId,
        order_id: orderId,
        tool_name: toolName,
        input_payload: input,
        output_payload: output,
        status,
        latency_ms: 8 + Math.floor(Math.random() * 11),
        created_at: new Date().toISOString(),
      };
      setTraces((prev) => [...prev, entry]);
    },
    [sessionId],
  );

  const upsertHistoryRecord = useCallback(
    (order: OrderDTO, outlet: OutletDTO, inv: InvoiceDTO | null, ownerName: string) => {
      const skuMap = new Map(skus.map((s) => [s.sku_id, s]));
      const rec: OrderHistoryRecord = {
        order_id: order.order_id,
        outlet_id: outlet.outlet_id,
        outlet_name: outlet.name,
        ordered_by: ownerName.trim() || undefined,
        status: order.status,
        total_paise: order.total_paise,
        invoice_id: inv?.invoice_id,
        timestamp: new Date().toISOString(),
        lines: order.lines.map((l) => {
          const s = skuMap.get(l.sku_id);
          return {
            sku_id: l.sku_id,
            label: s ? `${s.brand} ${s.product} ${s.pack_size}` : l.sku_id,
            quantity: l.quantity,
            unit: s?.unit ?? "unit",
            discount_bps: l.discount_bps,
            line_total_paise: l.line_total_paise,
          };
        }),
      };

      setHistory((prev) => {
        const next = [rec, ...prev.filter((r) => r.order_id !== rec.order_id)];
        saveHistory(next);
        return next;
      });
    },
    [skus],
  );

  const refreshApprovals = useCallback(async () => {
    if (!backendOnline) return;
    try {
      const res = await fetch(`${API_BASE}/api/approvals`);
      if (res.ok) {
        const data = (await res.json()) as ApprovalWithSummary[];
        setApprovals(data);
      }
    } catch {
      // ignore transient network errors
    }
  }, [backendOnline]);

  const refreshHistory = useCallback(async () => {
    if (!backendOnline) return;
    try {
      const res = await fetch(`${API_BASE}/api/orders`);
      if (res.ok) {
        const orders = (await res.json()) as OrderDTO[];
        const skuMap = new Map(skus.map((s) => [s.sku_id, s]));
        const outletMap = new Map(outlets.map((o) => [o.outlet_id, o]));
        const mappedRecords: OrderHistoryRecord[] = orders.map((order) => {
          const outlet = outletMap.get(order.outlet_id);
          return {
            order_id: order.order_id,
            outlet_id: order.outlet_id,
            outlet_name: outlet?.name ?? order.outlet_id,
            ordered_by: order.ordered_by ?? undefined,
            status: order.status,
            total_paise: order.total_paise,
            timestamp: order.updated_at || order.created_at,
            lines: order.lines.map((l) => {
              const s = skuMap.get(l.sku_id);
              return {
                sku_id: l.sku_id,
                label: s ? `${s.brand} ${s.product} ${s.pack_size}` : l.sku_id,
                quantity: l.quantity,
                unit: s?.unit ?? "unit",
                discount_bps: l.discount_bps,
                line_total_paise: l.line_total_paise,
              };
            }),
          };
        });
        setHistory(mappedRecords);
        saveHistory(mappedRecords);
      }
    } catch {
      // ignore transient network errors
    }
  }, [backendOnline, outlets, skus]);

  const setOrderedBy = useCallback(
    (val: string) => {
      setOrderedByState(val);
      if (backendOnline && activeOrder?.order_id) {
        fetch(`${API_BASE}/api/orders/${activeOrder.order_id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ordered_by: val.trim() || null }),
        }).catch(() => {});
      }
    },
    [activeOrder?.order_id, backendOnline],
  );

  // Bootstrap backend connection, catalog, session, and SSE trace stream
  useEffect(() => {
    let cancelled = false;
    let sse: EventSource | null = null;

    async function init() {
      try {
        const healthRes = await fetch(`${API_BASE}/health`);
        if (!healthRes.ok) throw new Error("Backend unavailable");
        if (cancelled) return;

        setBackendOnline(true);

        const [outletsRes, skusRes, sessRes, approvalsRes, ordersRes] = await Promise.all([
          fetch(`${API_BASE}/api/outlets`),
          fetch(`${API_BASE}/api/skus`),
          fetch(`${API_BASE}/api/sessions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rep_id: "REP-RAVI-01", route_code: "R1" }),
          }),
          fetch(`${API_BASE}/api/approvals`),
          fetch(`${API_BASE}/api/orders`),
        ]);

        if (cancelled) return;

        let loadedOutlets: OutletDTO[] = [];
        let loadedSkus: SkuDTO[] = [];

        if (outletsRes.ok) {
          loadedOutlets = (await outletsRes.json()) as OutletDTO[];
          setOutlets(loadedOutlets);
        }
        if (skusRes.ok) {
          loadedSkus = (await skusRes.json()) as SkuDTO[];
          setSkus(loadedSkus);
        }
        if (approvalsRes.ok) setApprovals((await approvalsRes.json()) as ApprovalWithSummary[]);

        if (ordersRes && ordersRes.ok) {
          const ordData = (await ordersRes.json()) as OrderDTO[];
          if (ordData.length > 0) {
            const skuMap = new Map((loadedSkus.length ? loadedSkus : skus).map((s) => [s.sku_id, s]));
            const outletMap = new Map(
              (loadedOutlets.length ? loadedOutlets : outlets).map((o) => [o.outlet_id, o]),
            );
            const mappedRecords: OrderHistoryRecord[] = ordData.map((order) => {
              const outlet = outletMap.get(order.outlet_id);
              return {
                order_id: order.order_id,
                outlet_id: order.outlet_id,
                outlet_name: outlet?.name ?? order.outlet_id,
                ordered_by: order.ordered_by ?? undefined,
                status: order.status,
                total_paise: order.total_paise,
                timestamp: order.updated_at || order.created_at,
                lines: order.lines.map((l) => {
                  const s = skuMap.get(l.sku_id);
                  return {
                    sku_id: l.sku_id,
                    label: s ? `${s.brand} ${s.product} ${s.pack_size}` : l.sku_id,
                    quantity: l.quantity,
                    unit: s?.unit ?? "unit",
                    discount_bps: l.discount_bps,
                    line_total_paise: l.line_total_paise,
                  };
                }),
              };
            });
            setHistory(mappedRecords);
            saveHistory(mappedRecords);
          }
        }

        if (sessRes.ok) {
          const sess = (await sessRes.json()) as { session_id: string };
          setSessionId(sess.session_id);
        }

        // Open live SSE Trace stream
        sse = new EventSource(`${API_BASE}/api/trace/stream`);
        sse.onmessage = (ev) => {
          try {
            const entry = JSON.parse(ev.data) as TraceEntry;
            setTraces((prev) =>
              prev.some((t) => t.event_id === entry.event_id) ? prev : [...prev, entry],
            );
          } catch {
            // ignore keepalive
          }
        };
      } catch {
        if (!cancelled) {
          setBackendOnline(false);
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
      sse?.close();
      const ws = wsRef.current;
      ws?.close();
    };
  }, []);

  // Speak read-back aloud (driving the 48-particle energetic speaking state)
  const playSpokenReadBack = useCallback((summary: string) => {
    setIsSimulatedSpeaking(true);
    const pulseTimer = window.setInterval(() => {
      setSimSpeakAudio(0.4 + Math.random() * 0.58);
    }, 80);

    const finish = () => {
      window.clearInterval(pulseTimer);
      setIsSimulatedSpeaking(false);
      setSimSpeakAudio(0);
    };

    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(summary);
        utter.lang = "en-IN";
        utter.rate = 1.04;
        utter.onend = finish;
        utter.onerror = finish;
        window.speechSynthesis.speak(utter);
        // Safety ceiling in case browser suppresses speechSynthesis events
        window.setTimeout(finish, 7500);
        return;
      } catch {
        // fall through to timed animation
      }
    }
    window.setTimeout(finish, 3200);
  }, []);

  // Backend REST tool dispatcher
  const dispatchBackendTool = useCallback(
    async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
      const res = await fetch(`${API_BASE}/api/sessions/${sessionId}/tool`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, args }),
      });
      if (!res.ok) {
        throw new Error(`Tool ${name} failed (${res.status})`);
      }
      const body = (await res.json()) as {
        result: Record<string, unknown>;
        trace_entries?: TraceEntry[];
      };
      if (body.trace_entries?.length) {
        setTraces((prev) => {
          const seen = new Set(prev.map((e) => e.event_id));
          const fresh = body.trace_entries!.filter((e) => !seen.has(e.event_id));
          return fresh.length ? [...prev, ...fresh] : prev;
        });
      }
      return body.result;
    },
    [sessionId],
  );

  const selectOutletManual = useCallback(
    async (outlet: OutletDTO) => {
      setBusy(true);
      setBreachReason(null);
      setReadBackSummary(null);
      setInvoice(null);
      try {
        if (backendOnline) {
          const result = await dispatchBackendTool("resolve_outlet", { query: outlet.name });
          if (result.status === "MATCHED" && result.order_id) {
            const matchedOutlet = (result.outlet as OutletDTO | undefined) ?? outlet;
            setActiveOutlet(matchedOutlet);
            setActiveOrder({
              order_id: String(result.order_id),
              outlet_id: matchedOutlet.outlet_id,
              rep_id: "REP-RAVI-01",
              status: "DRAFT",
              total_paise: 0,
              lines: [],
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          }
        } else {
          const newOrder: OrderDTO = {
            order_id: `ORD-20261130-${String(orderSeqRef.current++).padStart(4, "0")}`,
            outlet_id: outlet.outlet_id,
            rep_id: "REP-RAVI-01",
            status: "DRAFT",
            total_paise: 0,
            lines: [],
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          setActiveOutlet(outlet);
          setActiveOrder(newOrder);
          pushSandboxTrace(
            "resolve_outlet",
            { query: outlet.name },
            { status: "MATCHED", outlet_id: outlet.outlet_id, order_id: newOrder.order_id },
            "OK",
            newOrder.order_id,
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [backendOnline, dispatchBackendTool, pushSandboxTrace],
  );

  // Parse a full Hinglish/Tanglish utterance -> stream greyed AgenticChecklist -> crystallize editable card
  const submitUtterance = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      setIsParsing(true);
      setBusy(true);
      setLiveTranscript(text);
      setBreachReason(null);
      setReadBackSummary(null);
      setInvoice(null);
      setAgenticSteps([{ id: "init", text: "Analyzing spoken Hinglish stream...", state: "running" }]);

      const lower = text.toLowerCase();

      try {
        let currentOutlet = activeOutlet;
        let currentOrder = activeOrder;

        // 1. Try matching an outlet mentioned in the utterance (or keep existing)
        const matchedOutletFromText = outlets.find(
          (o) =>
            lower.includes(o.name.toLowerCase()) ||
            o.aliases.some((a) => lower.includes(a.toLowerCase())),
        );

        if (matchedOutletFromText && matchedOutletFromText.outlet_id !== currentOutlet?.outlet_id) {
          pushStep(`Matching outlet “${matchedOutletFromText.name}”...`, "running");
          currentOutlet = matchedOutletFromText;
          if (backendOnline) {
            const res = await dispatchBackendTool("resolve_outlet", {
              query: matchedOutletFromText.aliases[0] || matchedOutletFromText.name,
            });
            if (res.status === "MATCHED" && res.order_id) {
              currentOutlet = (res.outlet as OutletDTO | undefined) ?? matchedOutletFromText;
              currentOrder = {
                order_id: String(res.order_id),
                outlet_id: currentOutlet.outlet_id,
                rep_id: "REP-RAVI-01",
                status: "DRAFT",
                total_paise: 0,
                lines: [],
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              };
            }
          } else {
            currentOrder = {
              order_id: `ORD-20261130-${String(orderSeqRef.current++).padStart(4, "0")}`,
              outlet_id: currentOutlet.outlet_id,
              rep_id: "REP-RAVI-01",
              status: "DRAFT",
              total_paise: 0,
              lines: [],
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            pushSandboxTrace(
              "resolve_outlet",
              { query: text },
              { status: "MATCHED", outlet_id: currentOutlet.outlet_id, order_id: currentOrder.order_id },
              "OK",
              currentOrder.order_id,
            );
          }
          setActiveOutlet(currentOutlet);
          setActiveOrder(currentOrder);
          pushStep(`Matched outlet: ${currentOutlet.name}`, "done");
        } else if (!currentOutlet) {
          // Default to Tiwari Provision Store if rep directly spoke items without naming shop
          const fallbackOutlet = outlets.find((o) => o.outlet_id === "OUT-006") ?? outlets[0];
          if (fallbackOutlet) {
            currentOutlet = fallbackOutlet;
            pushStep(`Opening draft for ${fallbackOutlet.name}...`, "running");
            if (backendOnline) {
              const res = await dispatchBackendTool("resolve_outlet", {
                query: fallbackOutlet.aliases[0] || fallbackOutlet.name,
              });
              if (res.status === "MATCHED" && res.order_id) {
                currentOutlet = (res.outlet as OutletDTO | undefined) ?? fallbackOutlet;
                currentOrder = {
                  order_id: String(res.order_id),
                  outlet_id: currentOutlet.outlet_id,
                  rep_id: "REP-RAVI-01",
                  status: "DRAFT",
                  total_paise: 0,
                  lines: [],
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                };
              }
            } else {
              currentOrder = {
                order_id: `ORD-20261130-${String(orderSeqRef.current++).padStart(4, "0")}`,
                outlet_id: currentOutlet.outlet_id,
                rep_id: "REP-RAVI-01",
                status: "DRAFT",
                total_paise: 0,
                lines: [],
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              };
            }
            setActiveOutlet(currentOutlet);
            setActiveOrder(currentOrder);
            pushStep(`Matched outlet: ${currentOutlet.name}`, "done");
          }
        }

        // 2. Split multi-item utterances ("aur", "and", ",") and parse each fragment
        const rawSegments = text
          .split(/\b(?:aur|and|plus)\b|,/i)
          .map((s) => s.trim())
          .filter(Boolean);

        let linesAdded = 0;

        for (const seg of rawSegments) {
          const segLower = seg.toLowerCase();
          // Strip outlet name/aliases from segment before passing to line_parser
          let cleanedSeg = seg;
          if (currentOutlet) {
            for (const token of [
              currentOutlet.name,
              currentOutlet.locality,
              ...currentOutlet.aliases,
              "ke yahan",
              "ke liye",
              "unka",
            ]) {
              if (token.trim()) {
                cleanedSeg = cleanedSeg.replace(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");
              }
            }
          }
          cleanedSeg = cleanedSeg.replace(/\s+/g, " ").trim();
          if (!cleanedSeg) continue;

          if (backendOnline) {
            pushStep(`Parsing “${cleanedSeg}”...`, "running");
            const lineRes = await dispatchBackendTool("add_or_update_line", {
              utterance_or_product: cleanedSeg,
            });
            if (lineRes.status === "OK" && lineRes.order) {
              currentOrder = lineRes.order as OrderDTO;
              setActiveOrder(currentOrder);
              const sku = lineRes.sku as SkuDTO | undefined;
              pushStep(
                `Added ${sku ? `${sku.brand} ${sku.product} (${sku.pack_size})` : cleanedSeg}`,
                "done",
              );
              linesAdded++;
            } else if (lineRes.status === "BLOCKED") {
              pushStep(String(lineRes.message || "Blocked by stock rule"), "warn");
            } else if (lineRes.status === "AMBIGUOUS") {
              pushStep(String(lineRes.message || "Needs pack clarification"), "warn");
            }
          } else {
            // Sandbox local match against seed SKUs
            const matchedSku = skus.find(
              (s) =>
                segLower.includes(s.product.toLowerCase()) ||
                segLower.includes(s.brand.toLowerCase()) ||
                s.aliases.some((a) => segLower.includes(a.toLowerCase())),
            );
            if (matchedSku && currentOrder) {
              const qty = extractSandboxQty(cleanedSeg);
              const discBps = computeDiscountBps(matchedSku.sku_id, qty);
              const lineTotal = computeLinePaise(qty, matchedSku.base_price_paise, discBps);
              const existingIdx = currentOrder.lines.findIndex((l) => l.sku_id === matchedSku.sku_id);
              const newLine: OrderLineDTO = {
                id: existingIdx >= 0 ? currentOrder.lines[existingIdx].id : currentOrder.lines.length + 1,
                order_id: currentOrder.order_id,
                sku_id: matchedSku.sku_id,
                quantity: qty,
                unit_price_paise: matchedSku.base_price_paise,
                discount_bps: discBps,
                line_total_paise: lineTotal,
              };
              const nextLines =
                existingIdx >= 0
                  ? currentOrder.lines.map((l, idx) => (idx === existingIdx ? newLine : l))
                  : [...currentOrder.lines, newLine];
              const totalPaise = nextLines.reduce((acc, l) => acc + l.line_total_paise, 0);
              currentOrder = {
                ...currentOrder,
                status: "DRAFT",
                lines: nextLines,
                total_paise: totalPaise,
                updated_at: new Date().toISOString(),
              };
              setActiveOrder(currentOrder);
              pushStep(
                `Added ${qty} ${matchedSku.unit} ${matchedSku.brand} ${matchedSku.product}${
                  discBps > 0 ? ` (-${discBps / 100}% scheme)` : ""
                }`,
                "done",
              );
              pushSandboxTrace(
                "add_or_update_line",
                { utterance_or_product: cleanedSeg },
                { status: "OK", sku_id: matchedSku.sku_id, quantity: qty, total_paise: totalPaise },
                "OK",
                currentOrder.order_id,
              );
              linesAdded++;
            }
          }
        }

        if (linesAdded === 0) {
          pushStep("No exact SKU matched — edit or add manually below", "warn");
        } else {
          pushStep("Draft locked — review & edit items below", "done");
        }

        // Brief pause so user sees the final greyed checkmark before card crystallizes
        await new Promise((r) => window.setTimeout(r, 420));
      } finally {
        setIsParsing(false);
        setBusy(false);
      }
    },
    [activeOrder, activeOutlet, backendOnline, dispatchBackendTool, outlets, pushSandboxTrace, pushStep, skus],
  );

  // Hold-to-Talk start: start mic + live amplitude + speech capture
  const handleHoldStart = useCallback(() => {
    if (busy) return;
    setIsHoldingMic(true);
    setLiveTranscript("");
    transcriptBufferRef.current = "";
    setAgenticSteps([{ id: "listen", text: "Listening to voice input...", state: "running" }]);

    void voice.startMicCapture();

    // Start browser speech recognition if available so spoken Hinglish turns into structured items on release
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (SpeechCtor) {
      try {
        const rec = new SpeechCtor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "en-IN";
        rec.onresult = (ev) => {
          let combined = "";
          for (let i = 0; i < ev.results.length; i++) {
            combined += ev.results[i][0].transcript + " ";
          }
          const clean = combined.trim();
          transcriptBufferRef.current = clean;
          setLiveTranscript(clean);
          if (clean.length > 4) {
            pushStep(`Hearing: “${clean.slice(0, 42)}${clean.length > 42 ? "…" : ""}”`, "running");
          }
        };
        rec.onerror = () => {
          // Graceful no-op if browser blocks Web Speech API
        };
        rec.start();
        speechRef.current = rec;
      } catch {
        speechRef.current = null;
      }
    }
  }, [busy, pushStep, voice]);

  // Hold-to-Talk release: stop recording & lock draft list
  const handleHoldEnd = useCallback(() => {
    if (!isHoldingMic) return;
    setIsHoldingMic(false);
    voice.stopMicCapture();

    if (speechRef.current) {
      try {
        speechRef.current.stop();
      } catch {
        // ignore
      }
      speechRef.current = null;
    }

    const spoken = transcriptBufferRef.current.trim();
    if (spoken) {
      void submitUtterance(spoken);
    } else if (!activeOrder) {
      // If mic had no speech/blocked in demo browser, load a realistic quick-editable draft hint
      setAgenticSteps([
        {
          id: "hint",
          text: "No speech detected — tap the keyboard icon below or hold & speak",
          state: "warn",
        },
      ]);
    }
  }, [activeOrder, isHoldingMic, submitUtterance, voice]);

  const updateLineQty = useCallback(
    async (skuId: string, newQty: number) => {
      if (!activeOrder) return;
      setBusy(true);
      setBreachReason(null);
      setReadBackSummary(null);
      try {
        if (backendOnline) {
          const res = await dispatchBackendTool("remove_or_correct_line", {
            sku_id: skuId,
            new_quantity: Math.max(0, newQty),
          });
          if (res.status === "OK" && res.order) {
            setActiveOrder(res.order as OrderDTO);
          }
        } else {
          const nextLines =
            newQty <= 0
              ? activeOrder.lines.filter((l) => l.sku_id !== skuId)
              : activeOrder.lines.map((l) => {
                  if (l.sku_id !== skuId) return l;
                  const discBps = computeDiscountBps(skuId, newQty);
                  return {
                    ...l,
                    quantity: newQty,
                    discount_bps: discBps,
                    line_total_paise: computeLinePaise(newQty, l.unit_price_paise, discBps),
                  };
                });
          const totalPaise = nextLines.reduce((acc, l) => acc + l.line_total_paise, 0);
          setActiveOrder({
            ...activeOrder,
            status: "DRAFT",
            lines: nextLines,
            total_paise: totalPaise,
            updated_at: new Date().toISOString(),
          });
          pushSandboxTrace(
            "remove_or_correct_line",
            { sku_id: skuId, new_quantity: Math.max(0, newQty) },
            { status: "OK", total_paise: totalPaise },
            "OK",
            activeOrder.order_id,
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [activeOrder, backendOnline, dispatchBackendTool, pushSandboxTrace],
  );

  const addSkuManual = useCallback(
    async (sku: SkuDTO) => {
      if (!activeOrder) return;
      setBusy(true);
      setBreachReason(null);
      setReadBackSummary(null);
      try {
        const existing = activeOrder.lines.find((l) => l.sku_id === sku.sku_id);
        const targetQty = existing ? existing.quantity + 1 : 1;

        if (backendOnline) {
          const res = await dispatchBackendTool("add_or_update_line", {
            utterance_or_product: `${targetQty} ${sku.unit} ${sku.brand} ${sku.product} ${sku.pack_size}`,
            quantity: targetQty,
            pack_size: sku.pack_size,
          });
          if (res.status === "OK" && res.order) {
            setActiveOrder(res.order as OrderDTO);
          }
        } else {
          const discBps = computeDiscountBps(sku.sku_id, targetQty);
          const lineTotal = computeLinePaise(targetQty, sku.base_price_paise, discBps);
          const nextLines = existing
            ? activeOrder.lines.map((l) =>
                l.sku_id === sku.sku_id
                  ? { ...l, quantity: targetQty, discount_bps: discBps, line_total_paise: lineTotal }
                  : l,
              )
            : [
                ...activeOrder.lines,
                {
                  id: activeOrder.lines.length + 1,
                  order_id: activeOrder.order_id,
                  sku_id: sku.sku_id,
                  quantity: targetQty,
                  unit_price_paise: sku.base_price_paise,
                  discount_bps: discBps,
                  line_total_paise: lineTotal,
                },
              ];
          const totalPaise = nextLines.reduce((acc, l) => acc + l.line_total_paise, 0);
          setActiveOrder({
            ...activeOrder,
            status: "DRAFT",
            lines: nextLines,
            total_paise: totalPaise,
            updated_at: new Date().toISOString(),
          });
          pushSandboxTrace(
            "add_or_update_line",
            { sku_id: sku.sku_id, quantity: targetQty },
            { status: "OK", total_paise: totalPaise },
            "OK",
            activeOrder.order_id,
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [activeOrder, backendOnline, dispatchBackendTool, pushSandboxTrace],
  );

  // Step 1 of Commit Gate: Deterministic Rules Check -> Breach Lock OR Spoken Read-back
  const verifyAndPrepareConfirm = useCallback(async () => {
    if (!activeOrder || !activeOutlet) return;
    setBusy(true);
    try {
      const skuMap = new Map(skus.map((s) => [s.sku_id, s]));
      const itemsText = activeOrder.lines
        .map((l) => {
          const s = skuMap.get(l.sku_id);
          return `${l.quantity} ${s?.unit ?? "unit"} ${s ? `${s.brand} ${s.product} ${s.pack_size}` : l.sku_id}`;
        })
        .join(", ");
      const summary = `${activeOutlet.name}: ${itemsText}. Total ${formatRupees(activeOrder.total_paise)}. Confirm karein?`;

      if (backendOnline) {
        const rulesRes = await dispatchBackendTool("check_order_rules", {});
        const requiresApproval = Boolean(rulesRes.requires_approval);
        const approvedOverride = Boolean(rulesRes.approved_override);

        if (requiresApproval && !approvedOverride) {
          const creditObj = rulesRes.credit as { reason?: string; excess_amount_paise?: number } | undefined;
          const excess = creditObj?.excess_amount_paise
            ? ` (Excess ${formatRupees(creditObj.excess_amount_paise)})`
            : "";
          setBreachReason(`${creditObj?.reason || "POLICY_BREACH"}${excess}`);
          return;
        }

        const rbRes = await dispatchBackendTool("record_read_back", {
          spoken_summary: summary,
        });
        if (rbRes.status === "OK") {
          setActiveOrder({ ...activeOrder, status: "CONFIRMING" });
          setReadBackSummary(summary);
          playSpokenReadBack(summary);
        } else if (rbRes.status === "BLOCKED") {
          setBreachReason(String(rbRes.reason || "RULE_BLOCKED"));
        }
      } else {
        const exposure = activeOutlet.outstanding_paise + activeOrder.total_paise;
        const alreadyApproved = approvals.some(
          (a) => a.approval.order_id === activeOrder.order_id && a.approval.status === "APPROVED",
        );

        if (exposure > activeOutlet.credit_limit_paise && !alreadyApproved) {
          const excess = exposure - activeOutlet.credit_limit_paise;
          setBreachReason(`CREDIT_LIMIT_EXCEEDED (Excess ${formatRupees(excess)})`);
          pushSandboxTrace(
            "check_order_rules",
            {},
            { status: "BLOCKED", reason: "CREDIT_LIMIT_EXCEEDED", excess_amount_paise: excess },
            "BLOCKED",
            activeOrder.order_id,
          );
          return;
        }

        pushSandboxTrace(
          "record_read_back",
          { spoken_summary: summary },
          { status: "OK", order_status: "CONFIRMING" },
          "OK",
          activeOrder.order_id,
        );
        setActiveOrder({ ...activeOrder, status: "CONFIRMING" });
        setReadBackSummary(summary);
        playSpokenReadBack(summary);
      }
    } finally {
      setBusy(false);
    }
  }, [
    activeOrder,
    activeOutlet,
    approvals,
    backendOnline,
    dispatchBackendTool,
    playSpokenReadBack,
    pushSandboxTrace,
    skus,
  ]);

  const sendForApproval = useCallback(async () => {
    if (!activeOrder || !activeOutlet) return;
    setBusy(true);
    try {
      const code = breachReason?.split(" ")[0] || "CREDIT_LIMIT_EXCEEDED";
      if (backendOnline) {
        const res = await dispatchBackendTool("request_manager_approval", { reason_code: code });
        if (res.status === "OK") {
          const updated: OrderDTO = { ...activeOrder, status: "PENDING_APPROVAL" };
          setActiveOrder(updated);
          upsertHistoryRecord(updated, activeOutlet, null, orderedBy);
          await refreshApprovals();
        }
      } else {
        const reqId = `APR-${String(approvalSeqRef.current++).padStart(6, "0")}`;
        const updated: OrderDTO = { ...activeOrder, status: "PENDING_APPROVAL" };
        setActiveOrder(updated);
        setApprovals((prev) => [
          {
            approval: {
              request_id: reqId,
              order_id: activeOrder.order_id,
              reason_code: code,
              status: "PENDING",
              decided_by: null,
              decided_at: null,
              created_at: new Date().toISOString(),
            },
            order_total_paise: activeOrder.total_paise,
            outlet_name: activeOutlet.name,
            outlet_id: activeOutlet.outlet_id,
          },
          ...prev,
        ]);
        upsertHistoryRecord(updated, activeOutlet, null, orderedBy);
        pushSandboxTrace(
          "request_manager_approval",
          { reason_code: code },
          { status: "OK", request_id: reqId, order_status: "PENDING_APPROVAL" },
          "OK",
          activeOrder.order_id,
        );
      }
    } finally {
      setBusy(false);
    }
  }, [
    activeOrder,
    activeOutlet,
    backendOnline,
    breachReason,
    dispatchBackendTool,
    orderedBy,
    pushSandboxTrace,
    refreshApprovals,
    upsertHistoryRecord,
  ]);

  const decideApproval = useCallback(
    async (requestId: string, approved: boolean) => {
      setBusy(true);
      try {
        if (backendOnline) {
          const res = await fetch(`${API_BASE}/api/approvals/${requestId}/decide`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ approved, decided_by: "Manager Anita" }),
          });
          if (res.ok) {
            const body = (await res.json()) as { order: OrderDTO };
            await refreshApprovals();
            if (activeOrder && body.order.order_id === activeOrder.order_id) {
              setActiveOrder(body.order);
              if (approved) setBreachReason(null);
            }
          }
        } else {
          let targetOrderId: string | null = null;
          setApprovals((prev) =>
            prev.map((item) => {
              if (item.approval.request_id !== requestId) return item;
              targetOrderId = item.approval.order_id;
              return {
                ...item,
                approval: {
                  ...item.approval,
                  status: approved ? "APPROVED" : "REJECTED",
                  decided_by: "Manager Anita",
                  decided_at: new Date().toISOString(),
                },
              };
            }),
          );
          if (activeOrder && targetOrderId === activeOrder.order_id) {
            const nextStatus = approved ? "DRAFT" : "REJECTED";
            setActiveOrder({ ...activeOrder, status: nextStatus });
            if (approved) setBreachReason(null);
            if (!approved && activeOutlet) {
              upsertHistoryRecord({ ...activeOrder, status: "REJECTED" }, activeOutlet, null, orderedBy);
            }
          }
        }
      } finally {
        setBusy(false);
      }
    },
    [activeOrder, activeOutlet, backendOnline, orderedBy, refreshApprovals, upsertHistoryRecord],
  );

  // Step 2 of Commit Gate: Explicit Confirmation -> ERP Commit + Invoice + History Save
  const confirmCommit = useCallback(async () => {
    if (!activeOrder || !activeOutlet) return;
    setBusy(true);
    try {
      if (backendOnline) {
        const res = await dispatchBackendTool("commit_order", {
          confirmation_phrase: "Haan confirm kar do",
        });
        if (res.status === "OK") {
          const inv = (res.invoice as InvoiceDTO | null) ?? null;
          const committed: OrderDTO = { ...activeOrder, status: "COMMITTED" };
          setActiveOrder(committed);
          setInvoice(inv);
          setReadBackSummary(null);
          upsertHistoryRecord(committed, activeOutlet, inv, orderedBy);
          void refreshHistory();
          void refreshApprovals();
          playSpokenReadBack(`Order book ho gaya. Invoice ${inv?.invoice_id ?? ""} generate ho gaya hai.`);
        } else if (res.status === "BLOCKED") {
          setBreachReason(String(res.message || res.reason));
        }
      } else {
        const inv: InvoiceDTO = {
          invoice_id: `INV-${String(invoiceSeqRef.current++).padStart(6, "0")}`,
          order_id: activeOrder.order_id,
          total_paise: activeOrder.total_paise,
          created_at: new Date().toISOString(),
        };
        const committed: OrderDTO = { ...activeOrder, status: "COMMITTED" };
        setActiveOrder(committed);
        setInvoice(inv);
        setReadBackSummary(null);
        upsertHistoryRecord(committed, activeOutlet, inv, orderedBy);
        pushSandboxTrace(
          "commit_order",
          { confirmation_phrase: "Haan confirm kar do" },
          { status: "OK", order_status: "COMMITTED", invoice_id: inv.invoice_id },
          "OK",
          activeOrder.order_id,
        );
        playSpokenReadBack(`Order book ho gaya. Invoice ${inv.invoice_id} generate ho gaya hai.`);
      }
    } finally {
      setBusy(false);
    }
  }, [
    activeOrder,
    activeOutlet,
    backendOnline,
    dispatchBackendTool,
    orderedBy,
    playSpokenReadBack,
    pushSandboxTrace,
    refreshApprovals,
    refreshHistory,
    upsertHistoryRecord,
  ]);

  const startFreshOrder = useCallback(() => {
    setActiveOrder(null);
    setInvoice(null);
    setBreachReason(null);
    setReadBackSummary(null);
    setOrderedByState("");
    setAgenticSteps([]);
    setLiveTranscript("");
  }, []);

  const resetDemoDb = useCallback(async () => {
    startFreshOrder();
    setActiveOutlet(null);
    setTraces([]);
    setApprovals([]);
    setHistory([]);
    saveHistory([]);
    if (backendOnline) {
      try {
        await fetch(`${API_BASE}/api/admin/reset-demo`, { method: "POST" });
        const sessRes = await fetch(`${API_BASE}/api/sessions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rep_id: "REP-RAVI-01", route_code: "R1" }),
        });
        if (sessRes.ok) {
          const s = (await sessRes.json()) as { session_id: string };
          setSessionId(s.session_id);
        }
      } catch {
        // ignore
      }
    }
  }, [backendOnline, startFreshOrder]);

  // Derived 3D Blob state & live audio level
  const blobState: BlobState = isHoldingMic
    ? "listening"
    : voice.isModelSpeaking || isSimulatedSpeaking
      ? "speaking"
      : isParsing
        ? "parsing"
        : breachReason || activeOrder?.status === "PENDING_APPROVAL"
          ? "breach"
          : "idle";

  const liveAudioLevel = isSimulatedSpeaking ? simSpeakAudio : voice.audioLevel;
  const pendingApprovalCount = approvals.filter((a) => a.approval.status === "PENDING").length;

  return {
    backendOnline,
    outlets,
    skus,
    activeOutlet,
    activeOrder,
    invoice,
    orderedBy,
    setOrderedBy,
    breachReason,
    readBackSummary,
    isHoldingMic,
    isParsing,
    busy,
    agenticSteps,
    liveTranscript,
    approvals,
    pendingApprovalCount,
    traces,
    history,
    blobState,
    liveAudioLevel,
    handleHoldStart,
    handleHoldEnd,
    submitUtterance,
    selectOutletManual,
    updateLineQty,
    addSkuManual,
    verifyAndPrepareConfirm,
    sendForApproval,
    decideApproval,
    confirmCommit,
    startFreshOrder,
    resetDemoDb,
    refreshApprovals,
    refreshHistory,
  };
}
