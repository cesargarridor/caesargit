import { useRepoStore } from "../store/useRepoStore";
import { tx } from "./i18n";

export interface BranchToDelete { name: string; summary?: string }

/** Confirmación completa para borrar ramas locales: qué rama, su último commit, si tiene remota / commits sin subir y qué pasará.
 *  Devuelve null si cancela; si no, si hay que borrar también las remotas. */
export async function confirmDeleteBranches(items: BranchToDelete[]): Promise<{ alsoRemote: boolean } | null> {
  const s = useRepoStore.getState();
  const tab = s.activeTab();
  const infos = items.map((it) => ({ it, b: tab?.branches.find((x) => !x.isRemote && x.name === it.name) }));
  const remotes = infos.filter((x) => x.b?.upstream).map((x) => x.b!.upstream!);
  const unpushed = infos.filter((x) => (x.b?.ahead ?? 0) > 0);
  const one = items.length === 1 ? infos[0] : null;
  const details: { label: string; value: string; warn?: boolean }[] = [];
  if (one) {
    details.push({ label: tx("Rama"), value: one.it.name });
    if (one.b?.sha) details.push({ label: tx("Último commit"), value: `${one.b.sha.slice(0, 7)}${one.it.summary ? " · " + one.it.summary : ""}` });
    details.push({ label: tx("Remota"), value: one.b?.upstream ?? tx("Sin remota (solo existe en tu equipo)") });
  } else {
    details.push({ label: tx("Ramas"), value: items.map((i) => i.name).join(", ") });
  }
  if (unpushed.length) details.push({
    label: tx("Sin subir"), warn: true,
    value: unpushed.map((x) => `${x.it.name}: ${tx("{0} commit(s)", x.b!.ahead)}`).join(" · ") + " — " + tx("se perderían si no están en otra rama"),
  });
  const fields = remotes.length
    ? [{ key: "remote", label: remotes.length === 1 ? tx("Borrar también la remota {0}", remotes[0]) : tx("Borrar también sus ramas remotas ({0})", remotes.length), type: "checkbox" as const }]
    : [];
  const r = await s.ask({
    title: items.length > 1 ? tx("Borrar {0} ramas", items.length) : tx("Borrar rama"),
    message: tx("Se borra la rama aunque no esté fusionada. Los commits no desaparecen al instante: podrás recuperarlos con su hash."),
    details, fields, confirmLabel: tx("Borrar"), danger: true,
  });
  return r ? { alsoRemote: r.remote === "true" } : null;
}

/** Borra las ramas locales (y opcionalmente sus remotas). */
export async function deleteBranchesFlow(items: BranchToDelete[]): Promise<boolean> {
  const r = await confirmDeleteBranches(items);
  if (!r) return false;
  const s = useRepoStore.getState();
  const tab = s.activeTab();
  const ups = r.alsoRemote ? items.map((i) => tab?.branches.find((x) => !x.isRemote && x.name === i.name)?.upstream).filter((u): u is string => !!u) : [];
  await s.act("delete_branches", { names: items.map((i) => i.name), force: true });
  for (const full of ups) {
    const i = full.indexOf("/");
    await s.act("delete_remote_branch", { remote: full.slice(0, i), branch: full.slice(i + 1) });
  }
  return true;
}
