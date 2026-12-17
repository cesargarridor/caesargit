import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { invoke } from "@tauri-apps/api/core";
import { AlertTriangle, X } from "lucide-react";
import { useRepoStore, toAppError, type DialogField, type DialogState } from "./store/useRepoStore";
import { usePrefs } from "./store/usePrefs";
import { useToolPrefs } from "./store/useToolPrefs";
import { useGitEvents } from "./hooks/useGitEvents";
import { IS_MAC, RepoTabBar, TopStrip } from "./components/layout/RepoTabBar";
import { ActionToolbar } from "./components/layout/ActionToolbar";
import { Sidebar } from "./components/layout/Sidebar";
import { StatusBar } from "./components/layout/StatusBar";
import { NewTabView } from "./components/layout/NewTabView";
import { CommandPalette } from "./components/layout/CommandPalette";
import { CommitGraph } from "./components/graph/CommitGraph";
import CenterDiff from "./components/inspector/CenterDiff";
import { useCenterDiff } from "./store/useCenterDiff";
import WipPanel from "./components/inspector/WipPanel";
import CommitDetail from "./components/inspector/CommitDetail";
import BlameModal from "./components/inspector/BlameModal";
import UpdatePrompt from "./components/layout/UpdatePrompt";
import UpdateOverlay from "./components/layout/UpdateOverlay";
import HookBanner from "./components/layout/HookBanner";
import { EmptyState } from "./components/layout/Visuals";
import ThreeWayResolver from "./components/merge/ThreeWayResolver";
import InteractiveRebaseModal from "./components/merge/InteractiveRebaseModal";
import BisectBanner, { BISECT_CHANGED_EVENT } from "./components/tools/BisectBanner";

import { tx } from "./lib/i18n";
// Modales pesados: carga diferida
const CloneModal = lazy(() => import("./components/tools/CloneModal"));
const InitModal = lazy(() => import("./components/tools/InitModal"));
const RemotesModal = lazy(() => import("./components/tools/RemotesModal"));
const ReflogModal = lazy(() => import("./components/tools/ReflogModal"));
const PatchModal = lazy(() => import("./components/tools/PatchModal"));
const CompareView = lazy(() => import("./components/tools/CompareView"));
const SubmodulesModal = lazy(() => import("./components/tools/SubmodulesModal"));
const WorktreesModal = lazy(() => import("./components/tools/WorktreesModal"));
const LfsModal = lazy(() => import("./components/tools/LfsModal"));
const GitflowModal = lazy(() => import("./components/tools/GitflowModal"));
const HooksModal = lazy(() => import("./components/tools/HooksModal"));
const ActivityLogModal = lazy(() => import("./components/tools/ActivityLogModal"));
const ShortcutsModal = lazy(() => import("./components/tools/ShortcutsModal"));
const PreferencesModal = lazy(() => import("./components/settings/PreferencesModal"));
const RepoSettingsModal = lazy(() => import("./components/tools/RepoSettingsModal"));

const handleV = "relative w-[5px] shrink-0 cursor-col-resize bg-line/70 transition-colors hover:bg-amber data-[resize-handle-state=drag]:bg-amber";


function DialogHost() {
  const dialog = useRepoStore((s) => s.dialog);
  if (!dialog) return null;
  return <DialogBody key={dialog.title + dialog.fields.length} dialog={dialog} />;
}

function DialogBody({ dialog }: { dialog: DialogState }) {
  const close = useRepoStore((s) => s.closeDialog);
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(dialog.fields.map((f) => [f.key, f.initial ?? (f.type === "select" ? f.options?.[0]?.value ?? "" : "")])));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); first.current?.select(); }, []);
  const valid = dialog.fields.every((f) => f.optional || f.type === "checkbox" || f.type === "select" || vals[f.key].trim() !== "");
  const submit = () => { if (valid) close(vals); };
  const input = "w-full rounded-md border border-line bg-app px-2.5 py-1.5 text-sm outline-none focus:border-amber";
  const renderField = (f: DialogField, i: number) => (
    <label key={f.key} className="mb-3 block text-xs text-gray-400">
      {f.label}
      {f.type === "select" ? (
        <select className={`${input} mt-1`} value={vals[f.key]} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}>
          {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : f.type === "textarea" ? (
        <textarea className={`${input} mt-1 h-24`} value={vals[f.key]} placeholder={f.placeholder}
          onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
      ) : f.type === "checkbox" ? (
        <input type="checkbox" className="ml-2" checked={vals[f.key] === "true"}
          onChange={(e) => setVals({ ...vals, [f.key]: String(e.target.checked) })} />
      ) : (
        <input ref={i === 0 ? first : undefined} className={`${input} mt-1`} value={vals[f.key]} placeholder={f.placeholder}
          onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
      )}
    </label>
  );
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim/60 animate-fade-in"
      onKeyDown={(e) => { if (e.key === "Escape") close(null); }}>
      <div className="w-[420px] rounded-lg border border-line bg-elev p-5 shadow-2xl animate-pop-in">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-gray-100">
          {dialog.danger && <AlertTriangle size={15} className="shrink-0 text-git-deleted" />}{dialog.title}
        </h2>
        {dialog.message && <p className="mb-3 whitespace-pre-line break-words text-xs leading-relaxed text-gray-400">{dialog.message}</p>}
        {dialog.details && dialog.details.length > 0 && (
          <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-md border border-line bg-app px-3 py-2.5 text-xs">
            {dialog.details.map((d) => (
              <div key={d.label} className="contents">
                <dt className="text-gray-500">{d.label}</dt>
                <dd className={`min-w-0 break-words font-mono ${d.warn ? "text-amber" : "text-gray-200"}`}>{d.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {dialog.fields.map(renderField)}
        <div className="mt-2 flex justify-end gap-2">
          <button className="rounded-md px-3 py-1.5 text-xs text-gray-300 hover:bg-line" onClick={() => close(null)}>{tx("Cancelar")}</button>
          <button autoFocus={dialog.fields.length === 0} disabled={!valid} onClick={submit}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold text-onacc disabled:opacity-40 ${dialog.danger ? "bg-git-deleted" : "bg-amber hover:bg-amber-hover"}`}>
            {dialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** «¿Confías en este repositorio?»: se pregunta SIEMPRE al abrir un repo que no se haya aceptado antes. Escape = No. */
function TrustDialog() {
  const ask = useRepoStore((s) => s.trustAsk);
  const answer = useRepoStore((s) => s.answerTrust);
  useEffect(() => {
    if (!ask) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") answer("no"); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [ask, answer]);
  if (!ask) return null;
  const btn = "rounded-md px-3 py-1.5 text-xs font-semibold";
  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-scrim/60 animate-fade-in" role="dialog" aria-modal="true" aria-labelledby="trust-title">
      <div className="w-[480px] max-w-[94vw] rounded-lg border border-line bg-elev p-5 shadow-2xl animate-pop-in">
        <h2 id="trust-title" className="mb-1 flex items-center gap-2 text-sm font-semibold text-gray-100">
          <AlertTriangle size={15} className="text-amber" /> {tx("¿Confías en este repositorio?")}
        </h2>
        <p className="mb-3 text-xs leading-relaxed text-gray-400">
          {tx("Abrir un repositorio puede ejecutar código de sus autores (hooks, filtros…). Continúa solo si es tuyo o de alguien de confianza.")}
        </p>
        {ask.ctx && (
          <p className="mb-2 font-mono text-xs text-amber">{tx("Repositorio {0} de {1}: {2}", ask.ctx.index, ask.ctx.total, ask.ctx.name)}</p>
        )}
        <div className="mb-4 max-h-40 overflow-auto whitespace-pre-line break-words rounded-md border border-line bg-app px-3 py-2 text-[12px] leading-relaxed text-gray-300">
          {ask.message}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button autoFocus className={`${btn} text-gray-300 hover:bg-line`} onClick={() => answer("no")}>{ask.ctx ? tx("No a este") : tx("No")}</button>
          {ask.ctx && <button className={`${btn} text-gray-300 hover:bg-line`} onClick={() => answer("no-all")}>{tx("No a todos")}</button>}
          <button className={`${btn} border border-line text-gray-100 hover:bg-line`} onClick={() => answer("once")}>{ask.ctx ? tx("Sí a este, solo esta vez") : tx("Sí, solo esta vez")}</button>
          {ask.ctx && <button className={`${btn} border border-line text-gray-100 hover:bg-line`} onClick={() => answer("once-all")}>{tx("Sí a todos, solo esta vez")}</button>}
          <button className={`${btn} ${ask.ctx ? "border border-line text-gray-100 hover:bg-line" : "bg-amber text-onacc hover:bg-amber-hover"}`} onClick={() => answer("always")}>{ask.ctx ? tx("Sí a este, no volver a preguntar") : tx("Sí, no volver a preguntar")}</button>
          {ask.ctx && <button className={`${btn} bg-amber text-onacc hover:bg-amber-hover`} onClick={() => answer("always-all")}>{tx("Sí a todos, no volver a preguntar")}</button>}
        </div>
      </div>
    </div>
  );
}

/** Resume un error de git en un título claro y, si se puede, una pista de qué hacer. El texto completo queda en "Ver detalle". */
function friendlyError(raw: string): { title: string; hint?: string } {
  const t = raw.replace(/\r/g, "");
  const has = (re: RegExp) => re.test(t);
  if (has(/would be overwritten by (merge|checkout)/i)) {
    const files = t.split("\n").filter((l) => /^\s+\S/.test(l) && !/^\s*(error|fatal|please|aborting)/i.test(l)).map((l) => l.trim());
    return { title: tx("Tienes cambios locales que esta operación sobrescribiría"), hint: tx("Haz commit o stash de tus cambios y vuelve a intentarlo.") + (files.length ? "\n" + files.slice(0, 4).join("\n") + (files.length > 4 ? "\n…" : "") : "") };
  }
  if (has(/Failed to write item to store|credential|Credential Manager|aws\.exe/i)) return { title: tx("No se pudieron usar las credenciales guardadas"), hint: tx("Revisa el Credential Manager de tu sistema o vuelve a iniciar sesión en el remoto.") };
  if (has(/Authentication failed|could not read (Username|Password)|Permission denied \(publickey\)|HTTP 40[13]|access denied/i)) return { title: tx("No se pudo autenticar con el remoto"), hint: tx("Comprueba tu usuario, token o clave SSH.") };
  if (has(/Could not resolve host|unable to access|Connection (timed out|refused|reset)|Network is unreachable/i)) return { title: tx("No se pudo conectar con el remoto"), hint: tx("Comprueba tu conexión a internet o la URL del remoto.") };
  if (has(/CONFLICT|Automatic merge failed|could not apply/i)) return { title: tx("La operación dejó conflictos"), hint: tx("Resuélvelos en la lista de archivos en conflicto y continúa.") };
  if (has(/non-fast-forward|\[rejected\]|fetch first|Updates were rejected/i)) return { title: tx("El remoto tiene commits que no tienes"), hint: tx("Haz pull antes de subir tus cambios.") };
  if (has(/not a git repository/i)) return { title: tx("Esta carpeta no es un repositorio git") };
  if (has(/index\.lock/i)) return { title: tx("Hay otra operación de git en curso"), hint: tx("Espera a que termine; si no hay ninguna, borra .git/index.lock.") };
  if (has(/no upstream branch|has no upstream/i)) return { title: tx("La rama no tiene rama remota asociada"), hint: tx("Súbela primero con push para crearla.") };
  const line = t.split("\n").map((l) => l.trim()).find((l) => /^(fatal|error):/i.test(l)) ?? t.split("\n").find((l) => l.trim()) ?? t;
  return { title: line.replace(/^(fatal|error):\s*/i, "").slice(0, 160) };
}

function ToastItem({ t, dismiss }: { t: { id: number; kind: string; text: string }; dismiss: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  const isErr = t.kind === "error";
  const f = isErr ? friendlyError(t.text) : null;
  const long = !!f && (t.text.trim() !== f.title || !!f.hint);
  return (
    <div className={`pointer-events-auto flex items-start gap-2 rounded-md border bg-elev px-3 py-2 text-xs shadow-pop animate-slide-in ${isErr ? "border-git-deleted/60" : "border-line"}`}>
      <div className="min-w-0 flex-1">
        {f ? (
          <>
            <div className="flex items-start gap-1.5 font-semibold text-red-300"><AlertTriangle size={13} className="mt-px shrink-0" /><span className="break-words">{f.title}</span></div>
            {f.hint && <div className="mt-1 whitespace-pre-wrap break-words text-gray-300">{f.hint}</div>}
            {long && (
              <button className="mt-1 text-[11px] text-gray-500 underline hover:text-gray-200" onClick={() => setOpen((v) => !v)}>
                {open ? tx("Ocultar detalle") : tx("Ver detalle")}
              </button>
            )}
            {open && <pre className="thin-scroll mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-black/30 p-2 font-mono text-[11px] text-red-300/90">{t.text}</pre>}
          </>
        ) : (
          <span className="whitespace-pre-wrap break-words text-gray-200">{t.text}</span>
        )}
      </div>
      <button onClick={() => dismiss(t.id)} className="shrink-0 text-gray-500 hover:text-gray-200"><X size={12} /></button>
    </div>
  );
}

function Toasts() {
  const toasts = useRepoStore((s) => s.toasts);
  const dismiss = useRepoStore((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[min(420px,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((t) => <ToastItem key={t.id} t={t} dismiss={dismiss} />)}
    </div>
  );
}

/** Barra fina animada bajo la toolbar durante pull/fetch/push (y la primera carga de un repo). */
function LoadBar() {
  const active = useRepoStore((s) => {
    const t = s.tabs.find((x) => x.info.id === s.activeId);
    // Solo operaciones de red y la primera carga del repo; stage, commit, refrescos, etc. no la encienden.
    return !!t && (t.net > 0 || (t.loading && t.rows.length === 0));
  });
  return (
    <div className="relative h-[3px] shrink-0 overflow-hidden bg-transparent" aria-hidden={!active}>
      {active && <div className="load-bar absolute inset-y-0 w-1/3 rounded-full bg-amber" />}
    </div>
  );
}

const OP_LABEL: Record<string, string> = { merge: "Merge", rebase: "Rebase", "cherry-pick": "Cherry-pick", revert: "Revert" };

function OperationBanner() {
  const tab = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId) ?? null);
  const run = useRepoStore((s) => s.act);
  const setModal = useRepoStore((s) => s.setModal);
  const op = tab?.status?.operation;
  if (!tab || !op) return null;
  const conflicts = tab.status?.files.filter((f) => f.conflicted) ?? [];
  return (
    <div className="flex items-center gap-3 border-b border-git-conflict/40 bg-git-conflict/10 px-4 py-2 text-xs">
      <AlertTriangle size={14} className="text-git-conflict" />
      <span className="font-semibold text-gray-100">{OP_LABEL[op] ?? op} {tx("en curso")}</span>
      {conflicts.length > 0 && (
        <span className="flex items-center gap-1 text-gray-300">
          <span className="animate-pulse-badge rounded-full bg-git-conflict px-1.5 py-px font-mono text-[12px] text-white">{conflicts.length}</span>
          {tx("conflictos:")}
          {conflicts.slice(0, 4).map((f) => (
            <button key={f.path} className="rounded bg-elev px-1.5 py-0.5 font-mono text-[13px] hover:text-amber"
              onClick={() => setModal({ kind: "conflict", path: f.path })}>{f.path}</button>
          ))}
          {conflicts.length > 4 && <span>+{conflicts.length - 4}</span>}
        </span>
      )}
      <div className="ml-auto flex gap-2">
        <button className="rounded-md border border-line px-3 py-1 hover:bg-elev" onClick={() => void run("op_abort")}>{tx("Abort")}</button>
        <button className="rounded-md bg-amber px-3 py-1 font-semibold text-onacc hover:bg-amber-hover disabled:opacity-40"
          disabled={conflicts.length > 0} title={conflicts.length ? tx("Resuelve los conflictos primero") : undefined}
          onClick={() => void run("op_continue")}>{tx("Continue")}</button>
      </div>
    </div>
  );
}

/** Modal {kind:"bisect"}: pide los commits bad/good, arranca el bisect y deja el banner activo. */
function BisectStarter({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    let alive = true;
    void (async () => {
      const st = useRepoStore.getState();
      const head = st.activeTab()?.status?.headSha ?? "HEAD";
      const r = await st.ask({
        title: tx("Iniciar bisect"), message: tx("Indica un commit malo y uno bueno (SHA, rama o tag). Git irá proponiendo commits intermedios."),
        fields: [{ key: "bad", label: tx("Commit malo"), initial: head === "HEAD" ? "HEAD" : head.slice(0, 12) }, { key: "good", label: tx("Commit bueno") }],
        confirmLabel: tx("Empezar"),
      });
      if (r && alive) {
        const res = await st.act("bisect_start", { bad: r.bad.trim(), good: r.good.trim() });
        if (res !== undefined) window.dispatchEvent(new CustomEvent(BISECT_CHANGED_EVENT));
      }
      if (alive) onClose();
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function Inspector() {
  const selection = useRepoStore((s) => s.selection);
  if (selection?.kind === "wip") return <WipPanel />;
  if (selection?.kind === "commit" || selection?.kind === "file") return <CommitDetail />;
  return <div className="h-full bg-panel"><EmptyState art="select" title={tx("Selecciona un commit")} hint={tx("Elige un commit del grafo o el nodo WIP para ver sus cambios.")} /></div>;
}

function Modals() {
  const modal = useRepoStore((s) => s.modal);
  const setModal = useRepoStore((s) => s.setModal);
  const close = () => setModal(null);
  if (!modal) return null;
  return (
    <Suspense fallback={null}>
      {modal.kind === "blame" && <BlameModal path={modal.path} rev={modal.rev} onClose={close} />}
      {modal.kind === "conflict" && <ThreeWayResolver path={modal.path} onClose={close} />}
      {modal.kind === "rebase" && <InteractiveRebaseModal baseSha={modal.baseSha} onClose={close} />}
      {modal.kind === "clone" && <CloneModal onClose={close} />}
      {modal.kind === "init" && <InitModal onClose={close} />}
      {modal.kind === "remotes" && <RemotesModal onClose={close} />}
      {modal.kind === "reflog" && <ReflogModal onClose={close} />}
      {modal.kind === "patch" && <PatchModal sha={modal.sha} onClose={close} />}
      {modal.kind === "compare" && <CompareView a={modal.a} b={modal.b} onClose={close} />}
      {modal.kind === "submodules" && <SubmodulesModal onClose={close} />}
      {modal.kind === "worktrees" && <WorktreesModal onClose={close} />}
      {modal.kind === "lfs" && <LfsModal onClose={close} />}
      {modal.kind === "gitflow" && <GitflowModal onClose={close} />}
      {modal.kind === "hooks" && <HooksModal onClose={close} />}
      {modal.kind === "activity" && <ActivityLogModal onClose={close} />}
      {modal.kind === "shortcuts" && <ShortcutsModal onClose={close} />}
      {modal.kind === "preferences" && <PreferencesModal onClose={close} />}
      {modal.kind === "repoSettings" && <RepoSettingsModal onClose={close} />}
      {modal.kind === "bisect" && <BisectStarter onClose={close} />}
    </Suspense>
  );
}

export default function App() {
  useGitEvents();
  // reabre las pestañas de la sesión anterior (al arrancar y tras actualizar la app)
  useEffect(() => { void useRepoStore.getState().restoreSession(); }, []);
  // Aviso si el git instalado es anterior al mínimo recomendado (parches de seguridad al clonar; auditoría B-04) o no existe.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      invoke<{ version: string; minimum: string; ok: boolean }>("check_git_version")
        .then((g) => {
          if (!g.ok) {
            useRepoStore.getState().toast(tx("Tu git ({0}) es anterior a la recomendada ({1}). Actualízalo: incluye correcciones de seguridad al clonar repositorios.", g.version || "versión desconocida", g.minimum));
          }
        })
        .catch(() => useRepoStore.getState().toast(tx("No se encontró git en este equipo. CaesarGit necesita git instalado y en el PATH.")));
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);
  const tab = useRepoStore((s) => s.tabs.find((t) => t.info.id === s.activeId) ?? null);
  const newTabOpen = useRepoStore((s) => s.newTabOpen);
  const zoom = usePrefs((s) => s.zoom);
  const globalLeft = usePrefs((s) => s.showLeftPanel);
  const globalRight = usePrefs((s) => s.showRightPanel);
  const vertical = usePrefs((s) => s.tabsLayout) === "left";
  const refsPanel = usePrefs((s) => s.refsPanel);
  const wantLeft = tab?.repoPrefs.showLeftPanel ?? globalLeft;
  const showLeft = (!vertical || refsPanel === "dock-left") && wantLeft;
  const showRefsRight = vertical && refsPanel === "dock-right" && wantLeft;
  const showRight = tab?.repoPrefs.showRightPanel ?? globalRight;

  // En cuanto una operación (pull, merge, rebase, cherry-pick, revert, stash pop/apply…) deja conflictos en la pestaña activa,
  // se abre el panel de conflictos y se avisa. Solo al pasar de 0 a N: no molesta mientras los vas resolviendo.
  useEffect(() => {
    const seen = new Map<string, number>();
    return useRepoStore.subscribe((s) => {
      for (const t of s.tabs) {
        const n = t.status?.files.filter((f) => f.conflicted).length ?? 0;
        const before = seen.get(t.info.id);
        seen.set(t.info.id, n);
        if (before === undefined || before > 0 || n === 0) continue;
        if (t.info.id !== s.activeId || t.modal) continue;
        const first = t.status?.files.find((f) => f.conflicted);
        if (first) {
          s.toast(tx("Hay {0} archivo(s) en conflicto. Resuélvelos para continuar.", n), "info");
          s.setModal({ kind: "conflict", path: first.path });
        }
      }
    });
  }, []);

  // ruta del ejecutable de git elegida en Preferencias (vacío = el del PATH)
  const gitPath = useToolPrefs((s) => s.gitPath);
  useEffect(() => {
    void invoke("set_git_path", { path: gitPath }).catch((e) => useRepoStore.getState().toast(toAppError(e).message));
  }, [gitPath]);
  // hooks de git desactivados en Preferencias
  const disabledHooks = useToolPrefs((s) => s.disabledHooks);
  useEffect(() => {
    void invoke("set_disabled_hooks", { names: disabledHooks ?? [] }).catch((e) => useRepoStore.getState().toast(toAppError(e).message));
  }, [disabledHooks]);

  // zoom de la interfaz (80-300 %) con el zoom nativo del webview: mantiene bien las coordenadas de menús y popovers
  useEffect(() => {
    void getCurrentWebview().setZoom(zoom / 100).catch(() => undefined);
  }, [zoom]);

  const centerOpen = useCenterDiff((s) => !!tab && s.target?.repoId === tab.info.id);
  const closeCenter = useCenterDiff((s) => s.close);
  const selection = useRepoStore((s) => s.selection);
  // si cambia la selección a otra cosa que el archivo mostrado (otro commit, WIP, nada), vuelve el grafo
  useEffect(() => {
    const t = useCenterDiff.getState().target;
    if (!t) return;
    if (!selection) closeCenter();
    else if (selection.kind === "commit" && (t.kind !== "commit" || t.sha !== selection.sha)) closeCenter();
    else if (selection.kind === "wip" && t.kind !== "wip") closeCenter();
  }, [selection, closeCenter]);
  const showMain = !!tab && !newTabOpen;
  return (
    <div className="flex h-full flex-col bg-app text-gray-200">
      {vertical ? (IS_MAC ? <TopStrip /> : null) : <RepoTabBar />}
      <div className="flex min-h-0 flex-1">
      {vertical && <RepoTabBar vertical />}
      <div className="flex min-w-0 flex-1 flex-col">
      {showMain && <ActionToolbar />}
      {showMain && <LoadBar />}
      {showMain && <HookBanner />}
      {showMain && <OperationBanner />}
      {showMain && <BisectBanner />}
      <div className="min-h-0 flex-1">
        {!showMain ? <NewTabView /> : (
          <PanelGroup direction="horizontal" autoSaveId="caesargit-main-v3" key={`${showLeft}-${showRefsRight}-${showRight}`}>
            {showLeft && (
              <>
                <Panel id="left" order={1} defaultSize={19} minSize={10} maxSize={50} className="bg-panel">
                  <div data-pane="sidebar" tabIndex={-1} className="h-full outline-none"><Sidebar /></div>
                </Panel>
                <PanelResizeHandle className={handleV} />
              </>
            )}
            <Panel id="center" order={2} defaultSize={53} minSize={20} className="relative">
              <CommitGraph />
              {centerOpen && <CenterDiff />}
            </Panel>
            {showRefsRight && (
              <>
                <PanelResizeHandle className={handleV} />
                <Panel id="refs-right" order={3} defaultSize={19} minSize={10} maxSize={50} className="bg-panel">
                  <div data-pane="sidebar" tabIndex={-1} className="h-full outline-none"><Sidebar /></div>
                </Panel>
              </>
            )}
            {showRight && (
              <>
                <PanelResizeHandle className={handleV} />
                <Panel id="right" order={4} defaultSize={28} minSize={14} maxSize={65} className="bg-panel">
                  <div data-pane="inspector" tabIndex={-1} className="h-full outline-none"><Inspector /></div>
                </Panel>
              </>
            )}
          </PanelGroup>
        )}
      </div>
      </div>
      </div>
      <StatusBar />
      <Modals />
      <CommandPalette />
      <UpdatePrompt />
      <DialogHost />
      <TrustDialog />
      <Toasts />
      <UpdateOverlay />
    </div>
  );
}
