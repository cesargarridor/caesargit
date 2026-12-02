import { create } from "zustand";

/** Mensaje de commit a medio escribir, por repositorio: sobrevive a refrescos, cambios de rama y de pestaña. */
interface Draft { summary: string; desc: string }
interface DraftStore {
  drafts: Record<string, Draft>;
  patch: (repo: string, p: Partial<Draft>) => void;
}

export const useCommitDraft = create<DraftStore>((set) => ({
  drafts: {},
  patch: (repo, p) => set((s) => ({ drafts: { ...s.drafts, [repo]: { ...(s.drafts[repo] ?? { summary: "", desc: "" }), ...p } } })),
}));

type Upd = string | ((prev: string) => string);

/** Como `useState` para el resumen y la descripción, pero guardado en el store por repo. */
export function useDraftText(repo: string | null) {
  const key = repo ?? "";
  const d = useCommitDraft((s) => s.drafts[key]);
  const summary = d?.summary ?? "";
  const desc = d?.desc ?? "";
  const apply = (field: "summary" | "desc") => (u: Upd) => {
    const cur = useCommitDraft.getState().drafts[key]?.[field] ?? "";
    useCommitDraft.getState().patch(key, { [field]: typeof u === "function" ? u(cur) : u });
  };
  return { summary, desc, setSummary: apply("summary"), setDesc: apply("desc") };
}
