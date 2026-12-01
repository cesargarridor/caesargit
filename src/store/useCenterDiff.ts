import { create } from "zustand";

/** Archivo cuyo diff se muestra a pantalla completa en el centro (como GitKraken). */
export type CenterTarget =
  | { repoId: string; kind: "wip"; path: string; staged: boolean }
  | { repoId: string; kind: "commit"; path: string; sha: string };

interface CenterDiffState {
  target: CenterTarget | null;
  open: (t: CenterTarget) => void;
  close: () => void;
}

export const useCenterDiff = create<CenterDiffState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
