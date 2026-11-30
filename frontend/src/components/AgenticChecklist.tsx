import { motion, AnimatePresence } from "framer-motion";
import { Check, AlertCircle } from "lucide-react";
import type { AgenticStep } from "../types/tars";

interface AgenticChecklistProps {
  steps: AgenticStep[];
  liveTranscript?: string;
}

export function AgenticChecklist({ steps, liveTranscript }: AgenticChecklistProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.2 }}
      className="mx-auto w-full max-w-[360px] px-2 py-2"
    >
      {liveTranscript && (
        <p className="mb-2.5 truncate text-center text-xs italic text-[var(--text-agentic)]">
          “{liveTranscript}”
        </p>
      )}

      <div className="space-y-2">
        <AnimatePresence initial={false}>
          {steps.map((step) => (
            <motion.div
              key={step.id}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
              className="flex items-center gap-2.5 text-[13px] leading-snug text-[var(--text-agentic)]"
            >
              {step.state === "running" && (
                <span className="relative flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                  <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-current opacity-35" />
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                </span>
              )}
              {step.state === "done" && (
                <Check className="h-3.5 w-3.5 shrink-0 opacity-75" />
              )}
              {step.state === "warn" && (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
              )}
              <span className={step.state === "running" ? "animate-pulse" : ""}>
                {step.text}
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
