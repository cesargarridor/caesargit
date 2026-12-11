import { useState, type ReactNode } from "react";
import { Check, Download, Keyboard, Loader2, Palette, PenTool, RefreshCw, Settings, ShieldCheck, Wrench } from "lucide-react";
import { THEMES, resolveTheme } from "../../lib/themes";
import { useUpdater } from "../../lib/updater";
import { type RefsPanel, ZOOM_MAX, ZOOM_MIN, clampZoom, usePrefs } from "../../store/usePrefs";
import { useRepoStore } from "../../store/useRepoStore";
import { useToolPrefs, type ToolPrefs } from "../../store/useToolPrefs";
import type { PullMode } from "../../types/git";
import { Swatch } from "./SettingsModal";
import { Btn, Check as Chk, Modal, Select, inputCls } from "../tools/ui";
import { SHORTCUT_GROUPS } from "../tools/shortcuts";
import { KeyCaps } from "../tools/ShortcutsModal";

import { tx, LANGS, getLang, setLang, type Lang } from "../../lib/i18n";
type Section = "general" | "ui" | "tools" | "signing" | "updates" | "shortcuts";
const NAV: { id: Section; label: string; icon: ReactNode }[] = [
  { id: "general", label: tx("General"), icon: <Settings size={14} /> },
  { id: "ui", label: tx("UI Customization"), icon: <Palette size={14} /> },
  { id: "tools", label: tx("External Tools"), icon: <Wrench size={14} /> },
  { id: "signing", label: tx("Commit Signing"), icon: <ShieldCheck size={14} /> },
  { id: "updates", label: tx("Actualizaciones"), icon: <Download size={14} /> },
  { id: "shortcuts", label: tx("Atajos"), icon: <Keyboard size={14} /> },
];

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-line/50 py-2.5 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="text-xs text-gray-200">{label}</div>
        {hint && <div className="mt-0.5 text-[13px] text-gray-500">{hint}</div>}
      </div>
      <div className="w-56 shrink-0">{children}</div>
    </div>
  );
}
const H = ({ children }: { children: ReactNode }) => <h3 className="mb-1 text-sm font-semibold text-gray-100">{children}</h3>;

async function applyToRepo(entries: [string, string | null][]) {
  const st = useRepoStore.getState();
  if (!st.activeId) { st.toast(tx("Abre un repositorio para aplicar estos ajustes")); return; }
  for (const [key, value] of entries) {
    if ((await st.act("set_repo_config", { key, value })) === undefined) return;
  }
  st.toast(tx("Aplicado al repositorio activo"), "info");
}

const HOOK_TOGGLES = ["pre-commit", "post-commit", "post-checkout", "post-merge", "pre-push"];

export default function PreferencesModal({ onClose }: { onClose?: () => void }) {
  const [sec, setSec] = useState<Section>("general");
  const p = useToolPrefs();
  const set = (v: Partial<ToolPrefs>) => p.set(v);
  const { themeId, accent, checkUpdates, zoom, defaultPull, autoFetchMinutes, fetchOnTabSwitch, fetchPrune, tabsLayout, refsPanel, set: setPrefs } = usePrefs();
  const up = useUpdater();
  const effAccent = accent ?? resolveTheme(themeId).accent;
  const hasRepo = useRepoStore((s) => s.activeId !== null);

  return (
    <Modal title={tx("Preferencias")} icon={<Settings size={15} />} onClose={onClose} width={920}
      footer={<><Btn small onClick={() => { p.reset(); setPrefs({ zoom: 100, defaultPull: "ff", autoFetchMinutes: 0 }); }}>{tx("Restablecer valores")}</Btn><Btn variant="primary" onClick={onClose}>{tx("Cerrar")}</Btn></>}>
      <div className="-m-4 flex h-[62vh]">
        <nav className="w-52 shrink-0 space-y-0.5 border-r border-line bg-panel p-2">
          {NAV.map((n) => (
            <button key={n.id} onClick={() => setSec(n.id)}
              className={`flex w-full items-center gap-2 rounded-md border-l-2 px-3 py-2 text-left text-xs transition ${sec === n.id ? "border-amber bg-amber/10 text-gray-100" : "border-transparent text-gray-400 hover:bg-line/60 hover:text-gray-200"}`}>
              {n.icon}{n.label}
            </button>
          ))}
        </nav>
        <div key={sec} className="min-w-0 flex-1 overflow-auto p-5 animate-fade-in">
          {sec === "general" && (
            <>
              <H>{tx("General")}</H>
              <Row label={tx("Idioma")} hint={tx("Se reinicia la interfaz; tus pestañas se mantienen.")}>
                <Select value={getLang()} onChange={(v) => { if (v !== getLang()) setLang(v as Lang); }}
                  options={LANGS.map((l) => ({ value: l.id, label: l.name }))} />
              </Row>
              <Row label={tx("Zoom de la interfaz")} hint={`${zoom} %`}>
                <input type="range" min={ZOOM_MIN} max={ZOOM_MAX} step={10} value={zoom} onChange={(e) => setPrefs({ zoom: clampZoom(Number(e.target.value)) })} className="w-full accent-amber" />
              </Row>
              <Row label={tx("Auto-fetch")} hint={tx("Fetch periódico de los repositorios abiertos")}>
                <Select value={String(autoFetchMinutes)} onChange={(v) => setPrefs({ autoFetchMinutes: Number(v) })}
                  options={[0, 1, 2, 5, 10, 15, 30, 60].map((m) => ({ value: String(m), label: m === 0 ? tx("Desactivado") : tx("Cada {0} min", m) }))} />
              </Row>
              <div className="py-2">
                <Chk checked={fetchOnTabSwitch} onChange={(v) => setPrefs({ fetchOnTabSwitch: v })}>{tx("Hacer fetch automático al cambiar de pestaña")}</Chk>
              </div>
              <div className="py-2">
                <Chk checked={fetchPrune} onChange={(v) => setPrefs({ fetchPrune: v })}>{tx("Quitar las ramas remotas borradas al hacer fetch")}</Chk>
              </div>
              <Row label={tx("Pull por defecto")}>
                <Select value={defaultPull} onChange={(v) => setPrefs({ defaultPull: v as PullMode })}
                  options={[{ value: "ff", label: tx("Fast-forward si es posible") }, { value: "rebase", label: tx("Rebase") }, { value: "merge", label: tx("Merge") }]} />
              </Row>
              <Row label={tx("Formato de fecha")}>
                <Select value={p.dateFormat} onChange={(v) => set({ dateFormat: v as ToolPrefs["dateFormat"] })}
                  options={[{ value: "relative", label: tx("Relativa (hace 2 h)") }, { value: "short", label: tx("Local corta") }, { value: "iso", label: tx("ISO 8601") }]} />
              </Row>
              <Row label={tx("Rama por defecto")} hint={tx("Para repositorios nuevos (init.defaultBranch)")}>
                <input className={inputCls} value={p.defaultBranch} onChange={(e) => set({ defaultBranch: e.target.value })} />
              </Row>
              <Row label={tx("Fuente de la interfaz")} hint={tx("Vacío = Inter / sistema")}>
                <input className={inputCls} value={p.uiFont} placeholder={tx("Inter")} onChange={(e) => set({ uiFont: e.target.value })} />
              </Row>
            </>
          )}

          {sec === "ui" && (
            <div className="space-y-6">
              <div>
                <H>{tx("Tema")}</H>
                <div className="mt-2 grid grid-cols-3 gap-3">
                  {THEMES.map((t) => {
                    const sel = t.id === themeId;
                    return (
                      <button key={t.id} onClick={() => setPrefs({ themeId: t.id })}
                        className={`rounded-lg border p-1.5 text-left transition hover:-translate-y-0.5 hover:border-amber/60 ${sel ? "border-amber shadow-glow" : "border-line"}`}>
                        <Swatch id={t.id} />
                        <div className="mt-1.5 flex items-center gap-1 px-0.5 text-xs text-gray-200">
                          <span className="truncate">{t.name}</span>{sel && <Check size={12} className="ml-auto shrink-0 text-amber" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <H>{tx("Color de acento")}</H>
                <div className="mt-2 flex items-center gap-3 text-xs text-gray-300">
                  <input type="color" value={effAccent} onChange={(e) => setPrefs({ accent: e.target.value })} className="h-8 w-12 cursor-pointer rounded border border-line bg-transparent" aria-label={tx("Acento personalizado")} />
                  <span className="font-mono text-gray-400">{effAccent}</span>
                  {accent && <Btn small onClick={() => setPrefs({ accent: null })}>{tx("Restablecer al del tema")}</Btn>}
                </div>
              </div>
              <div>
                <H>{tx("Distribución")}</H>
                <div className="py-2">
                  <Chk checked={tabsLayout === "left"} onChange={(v) => setPrefs({ tabsLayout: v ? "left" : "top" })}>{tx("Pestañas a la izquierda y ramas arriba")}</Chk>
                </div>
                {tabsLayout === "left" && (
                  <Row label={tx("Panel de ramas, tags y stashes")} hint={tx("Dónde va cuando las pestañas están a la izquierda")}>
                    <Select value={refsPanel} onChange={(v) => setPrefs({ refsPanel: v as RefsPanel })}
                      options={[
                        { value: "popover", label: tx("Desplegable en la barra superior") },
                        { value: "dock-left", label: tx("Panel fijo a la izquierda, junto a las pestañas") },
                        { value: "under-tabs", label: tx("Debajo de las pestañas") },
                        { value: "dock-right", label: tx("Panel fijo a la derecha del grafo") },
                        { value: "hidden", label: tx("Oculto") },
                      ]} />
                  </Row>
                )}
              </div>
              <div>
                <H>{tx("Densidad y columnas")}</H>
                <Row label={tx("Densidad")}>
                  <Select value={p.density} onChange={(v) => set({ density: v as ToolPrefs["density"] })}
                    options={[{ value: "compact", label: tx("Compacta") }, { value: "normal", label: tx("Normal") }, { value: "comfortable", label: tx("Cómoda") }]} />
                </Row>
                <div className="space-y-2 py-3">
                  <div className="text-xs text-gray-200">{tx("Columnas del grafo")}</div>
                  <Chk checked={p.showAuthor} onChange={(v) => set({ showAuthor: v })}>{tx("Autor")}</Chk>
                  <Chk checked={p.showDate} onChange={(v) => set({ showDate: v })}>{tx("Fecha")}</Chk>
                  <Chk checked={p.showSha} onChange={(v) => set({ showSha: v })}>{tx("SHA")}</Chk>
                </div>
              </div>
            </div>
          )}

          {sec === "tools" && (
            <>
              <H>{tx("Herramientas externas")}</H>
              <Row label={tx("Editor de código")} hint={tx("Para «Abrir en editor»")}>
                <Select value={p.editor} onChange={(v) => set({ editor: v })}
                  options={[{ value: "", label: tx("Editor de texto del sistema") }, ...["code", "cursor", "windsurf", "zed", "subl", "idea", "webstorm", "pycharm"].map((e) => ({ value: e, label: e }))]} />
              </Row>
              <Row label={tx("Terminal")} hint={tx("Vacío = terminal del sistema")}>
                <input className={inputCls} value={p.terminal} placeholder={tx("Terminal del sistema")} onChange={(e) => set({ terminal: e.target.value })} />
              </Row>
              <Row label={tx("Herramienta de diff")} hint={tx("diff.tool de git (ej. vscode, meld)")}>
                <input className={inputCls} value={p.diffTool} onChange={(e) => set({ diffTool: e.target.value })} />
              </Row>
              <Row label={tx("Herramienta de merge")} hint={tx("merge.tool de git")}>
                <input className={inputCls} value={p.mergeTool} onChange={(e) => set({ mergeTool: e.target.value })} />
              </Row>
              <Row label={tx("Ruta del ejecutable de git")} hint={tx("Vacío = git del PATH")}>
                <input className={inputCls} value={p.gitPath} placeholder={tx("git")} onChange={(e) => set({ gitPath: e.target.value })} />
              </Row>
              <H>{tx("Hooks de git")}</H>
              <div className="space-y-1 py-2">
                <div className="pb-1 text-[12px] text-gray-500">{tx("Marca los hooks del repositorio que quieres que se ejecuten. Los desmarcados se omiten sin tocar los archivos del repositorio.")}</div>
                {HOOK_TOGGLES.map((h) => (
                  <Chk key={h} checked={!(p.disabledHooks ?? []).includes(h)}
                    onChange={(v) => set({ disabledHooks: v ? (p.disabledHooks ?? []).filter((x) => x !== h) : [...(p.disabledHooks ?? []), h] })}>
                    <span className="font-mono">{h}</span>
                  </Chk>
                ))}
              </div>
              <div className="pt-3">
                <Btn disabled={!hasRepo} title={hasRepo ? undefined : tx("Abre un repositorio")}
                  onClick={() => void applyToRepo([["diff.tool", p.diffTool.trim() || null], ["merge.tool", p.mergeTool.trim() || null]])}>
                  <PenTool size={12} /> {tx("Aplicar diff/merge al repositorio activo")}
                </Btn>
              </div>
            </>
          )}

          {sec === "signing" && (
            <>
              <H>{tx("Firma de commits (valores por defecto)")}</H>
              <Row label={tx("Firmar commits")}><Chk checked={p.signCommits} onChange={(v) => set({ signCommits: v })}>{tx("commit.gpgsign")}</Chk></Row>
              <Row label={tx("Firmar tags")}><Chk checked={p.signTags} onChange={(v) => set({ signTags: v })}>{tx("tag.gpgsign")}</Chk></Row>
              <Row label={tx("Formato")}>
                <Select value={p.gpgFormat} onChange={(v) => set({ gpgFormat: v as ToolPrefs["gpgFormat"] })}
                  options={[{ value: "openpgp", label: tx("GPG (openpgp)") }, { value: "ssh", label: "SSH" }, { value: "x509", label: "x509" }]} />
              </Row>
              <Row label={tx("Clave de firma")} hint={tx("ID GPG o ruta de clave pública SSH")}>
                <input className={inputCls} value={p.signingKey} onChange={(e) => set({ signingKey: e.target.value })} />
              </Row>
              <div className="pt-3">
                <Btn disabled={!hasRepo} title={hasRepo ? undefined : tx("Abre un repositorio")}
                  onClick={() => void applyToRepo([
                    ["commit.gpgsign", String(p.signCommits)], ["tag.gpgsign", String(p.signTags)], ["gpg.format", p.gpgFormat],
                    ["user.signingkey", p.signingKey.trim() || null],
                  ])}>
                  <ShieldCheck size={12} /> {tx("Aplicar al repositorio activo")}
                </Btn>
              </div>
            </>
          )}

          {sec === "updates" && (
            <div className="space-y-3 text-xs text-gray-300">
              <H>{tx("Actualizaciones")}</H>
              <div className="flex items-center gap-3">
                <span>{tx("Versión actual")} <span className="font-mono text-gray-100">{up.current || "—"}</span></span>
                <button disabled={up.checking || up.installing} onClick={() => void up.check(true)}
                  className="ml-auto flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 hover:bg-line disabled:opacity-40">
                  {up.checking ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} {tx("Buscar actualizaciones")}
                </button>
              </div>
              {up.available && (
                <div className="rounded-md border border-amber/40 bg-amber/10 p-3 animate-fade-in">
                  <div className="font-semibold text-gray-100">{tx("Nueva versión")} {up.available.version}</div>
                  {up.available.notes && <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap font-sans text-gray-400">{up.available.notes}</pre>}
                  <div className="mt-2 flex items-center gap-2">
                    <button disabled={up.installing} onClick={() => void up.install()}
                      className="flex items-center gap-1.5 rounded-md bg-amber px-3 py-1 font-semibold text-onacc hover:bg-amber-hover disabled:opacity-60">
                      {up.installing ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                      {up.installing ? tx("Instalando{0}", up.progress != null ? ` ${up.progress}%` : "…") : tx("Instalar y reiniciar")}
                    </button>
                    {!up.installing && <button className="rounded-md px-3 py-1 hover:bg-line" onClick={up.dismiss}>{tx("Más tarde")}</button>}
                  </div>
                  {up.installing && up.progress != null && <div className="mt-2 h-1 overflow-hidden rounded bg-line"><div className="h-full bg-amber transition-all" style={{ width: `${up.progress}%` }} /></div>}
                </div>
              )}
              {!up.available && !up.checking && !up.error && <div className="text-gray-500">{tx("Estás al día.")}</div>}
              {up.error && <div className="text-git-deleted">{up.error}</div>}
              <Chk checked={checkUpdates} onChange={(v) => setPrefs({ checkUpdates: v })}>{tx("Comprobar actualizaciones automáticamente")}</Chk>
            </div>
          )}

          {sec === "shortcuts" && (
            <div className="space-y-5">
              <H>{tx("Atajos de teclado")}</H>
              {SHORTCUT_GROUPS.map((g) => (
                <section key={g.title}>
                  <h4 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-gray-500">{g.title}</h4>
                  <div className="space-y-1">
                    {g.items.map((i) => (
                      <div key={i.keys + i.label} className="flex items-center justify-between rounded px-1 py-0.5 hover:bg-line/40">
                        <span>{i.label}</span><KeyCaps keys={i.keys} />
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
