import { create } from "zustand";

export interface HookEventPayload {
  id: number;
  repo: string;
  hook: string;
  kind: "start" | "line" | "end";
  text?: string | null;
  ok?: boolean | null;
}

export interface HookRun {
  id: number;
  repo: string;
  hook: string;
  status: "running" | "ok" | "error";
  lines: string[];
}

const MAX_LINES = 3000;
/** Un hook que termina bien se quita solo a los 2 s; uno que falla se queda hasta que el usuario lo cierre. */
export const AUTO_HIDE_MS = 2000;

interface HookState {
  runs: HookRun[];
  apply: (e: HookEventPayload) => void;
  dismiss: (id: number) => void;
}

const timers = new Map<number, ReturnType<typeof setTimeout>>();

export const useHookRuns = create<HookState>((set, get) => ({
  runs: [],
  dismiss: (id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ runs: s.runs.filter((r) => r.id !== id) }));
  },
  apply: (e) =>
    set((s) => {
      if (e.kind === "start") {
        if (s.runs.some((r) => r.id === e.id)) return s;
        return { runs: [...s.runs, { id: e.id, repo: e.repo, hook: e.hook, status: "running", lines: [] }] };
      }
      return {
        runs: s.runs.map((r) => {
          if (r.id !== e.id) return r;
          if (e.kind === "line") {
            const lines = r.lines.length >= MAX_LINES ? [...r.lines.slice(1), e.text ?? ""] : [...r.lines, e.text ?? ""];
            return { ...r, lines };
          }
          const ok = e.ok !== false;
          if (ok) timers.set(e.id, setTimeout(() => get().dismiss(e.id), AUTO_HIDE_MS));
          return { ...r, status: ok ? "ok" : "error" };
        }),
      };
    }),
}));
