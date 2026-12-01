import { useEffect, useState } from "react";
import { GitMerge, Play, Flag } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import { Btn, ErrorBox, Field, Modal, SectionTitle, Spinner, inputCls, rd, useLoad, useRepoPath } from "./ui";
import type { FlowConfig, FlowKind, FlowStatus, ToolProps } from "./types";

import { tx } from "../../lib/i18n";
const KINDS: { kind: Exclude<FlowKind, "support">; label: string }[] = [
  { kind: "feature", label: tx("Feature") }, { kind: "release", label: tx("Release") }, { kind: "hotfix", label: tx("Hotfix") },
];

export default function GitflowModal({ onClose }: ToolProps) {
  const repoPath = useRepoPath();
  const { data, loading, error, reload } = useLoad<FlowStatus>(() => rd("flow_status", { repoPath }), [repoPath]);
  const [cfg, setCfg] = useState<FlowConfig | null>(null);
  const [names, setNames] = useState<Record<string, string>>({ feature: "", release: "", hotfix: "" });
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (data) setCfg(data.config); }, [data]);

  const doit = async (key: string, cmd: string, args: Record<string, unknown>) => {
    setBusy(key);
    const r = await useRepoStore.getState().act(cmd, args);
    setBusy(null);
    reload();
    return r;
  };
  const start = async (kind: FlowKind) => {
    const r = await doit(`s:${kind}`, "flow_start", { kind, name: names[kind].trim() });
    if (r !== undefined) setNames((n) => ({ ...n, [kind]: "" }));
  };
  const finish = async (kind: FlowKind, name: string) => {
    const tagging = kind === "release" || kind === "hotfix";
    const r = await useRepoStore.getState().ask({
      title: tx("Finalizar {0} «{1}»", kind, name), confirmLabel: tx("Finalizar"),
      message: kind === "feature" ? tx("Se fusiona en {0}.", cfg?.develop ?? "develop") : tx("Se fusiona en {0} y {1}.", cfg?.master ?? "main", cfg?.develop ?? "develop"),
      fields: [
        { key: "keepBranch", label: tx("Conservar la rama"), type: "checkbox", optional: true },
        { key: "squash", label: tx("Squash"), type: "checkbox", optional: true },
        ...(kind === "feature" ? [{ key: "noFf", label: tx("Sin fast-forward (--no-ff)"), type: "checkbox" as const, optional: true, initial: "true" }] : []),
        ...(tagging ? [
          { key: "tag", label: tx("Crear tag"), type: "checkbox" as const, optional: true, initial: "true" },
          { key: "tagMessage", label: tx("Mensaje del tag"), optional: true },
        ] : []),
        { key: "push", label: tx("Push a origin"), type: "checkbox", optional: true },
      ],
    });
    if (!r) return;
    await doit(`f:${kind}:${name}`, "flow_finish", {
      kind, name, opts: {
        keepBranch: r.keepBranch === "true", squash: r.squash === "true", noFf: r.noFf === "true",
        tag: r.tag === "true", tagMessage: r.tagMessage?.trim() || null, push: r.push === "true",
      },
    });
  };
  const init = async () => {
    if (cfg) await doit("init", "flow_init", { config: cfg });
  };
  const upd = (k: keyof FlowConfig, v: string) => cfg && setCfg({ ...cfg, [k]: v });

  const cfgFields: { k: keyof FlowConfig; label: string }[] = [
    { k: "master", label: tx("Rama de producción") }, { k: "develop", label: tx("Rama de desarrollo") },
    { k: "feature", label: tx("Prefijo feature") }, { k: "release", label: tx("Prefijo release") },
    { k: "hotfix", label: tx("Prefijo hotfix") }, { k: "support", label: tx("Prefijo support") },
    { k: "versionTag", label: tx("Prefijo de tag de versión") },
  ];

  return (
    <Modal title={tx("Gitflow")} icon={<GitMerge size={15} />} onClose={onClose} width={640}>
      {loading && !data && <Spinner />}
      {error && <ErrorBox>{error}</ErrorBox>}
      {data && cfg && !data.initialized && (
        <div className="space-y-3 animate-fade-in">
          <p className="text-gray-400">{tx("Gitflow no está inicializado en este repositorio. Define las ramas y prefijos.")}</p>
          <div className="grid grid-cols-2 gap-3">
            {cfgFields.map((f) => <Field key={f.k} label={f.label}><input className={inputCls} value={String(cfg[f.k])} onChange={(e) => upd(f.k, e.target.value)} /></Field>)}
          </div>
          <Btn variant="primary" onClick={init} busy={busy === "init"}><Play size={12} /> {tx("Inicializar Gitflow")}</Btn>
        </div>
      )}
      {data?.initialized && (
        <div className="space-y-4 animate-fade-in">
          <div className="flex gap-3 text-[13px] text-gray-400">
            <span>{tx("producción")} <span className="font-mono text-amber">{data.config.master}</span></span>
            <span>{tx("desarrollo")} <span className="font-mono text-amber">{data.config.develop}</span></span>
            {data.current && <span className="ml-auto">{tx("actual:")} <span className="font-mono text-gray-100">{data.current.kind}/{data.current.name}</span></span>}
          </div>
          {KINDS.map(({ kind, label }) => (
            <div key={kind} className="space-y-2">
              <SectionTitle>{label} ({data[kind].length})</SectionTitle>
              {data[kind].map((n) => (
                <div key={n} className="flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-1.5 transition hover:border-amber/40">
                  <span className="font-mono text-gray-400">{data.config[kind]}</span><span className="flex-1 font-semibold text-gray-100">{n}</span>
                  <Btn small onClick={() => finish(kind, n)} busy={busy === `f:${kind}:${n}`}><Flag size={11} /> {tx("Finish")}</Btn>
                </div>
              ))}
              <div className="flex gap-2">
                <input className={inputCls} placeholder={tx("Nombre del {0}", kind)} value={names[kind]} onChange={(e) => setNames({ ...names, [kind]: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter" && names[kind].trim()) void start(kind); }} />
                <Btn variant="primary" onClick={() => start(kind)} disabled={!names[kind].trim()} busy={busy === `s:${kind}`}>{tx("Start")}</Btn>
              </div>
            </div>
          ))}
          {data.support.length > 0 && (
            <div className="space-y-1">
              <SectionTitle>{tx("Support")}</SectionTitle>
              {data.support.map((n) => <div key={n} className="font-mono text-gray-300">{data.config.support}{n}</div>)}
            </div>
          )}
          <p className="text-[13px] text-gray-500">{tx("Los conflictos al finalizar dejan el merge en curso: resuélvelos desde el banner.")}</p>
        </div>
      )}
    </Modal>
  );
}
