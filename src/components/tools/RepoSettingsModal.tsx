import { useEffect, useMemo, useState } from "react";
import { Settings2 } from "lucide-react";
import { useRepoStore } from "../../store/useRepoStore";
import { Btn, Empty, ErrorBox, Field, Modal, SectionTitle, Select, Spinner, inputCls, rd, useLoad, useRepoPath } from "./ui";
import type { ConfigEntry, RemoteInfo, ToolProps } from "./types";

import { tx } from "../../lib/i18n";
type FieldDef =
  | { key: string; label: string; kind: "text"; placeholder?: string; hint?: string }
  | { key: string; label: string; kind: "select"; options: { value: string; label: string }[]; hint?: string };

const inherit = { value: "", label: tx("Heredar (global)") };
const bool = [inherit, { value: "true", label: tx("Sí") }, { value: "false", label: tx("No") }];

const GROUPS: { title: string; fields: FieldDef[] }[] = [
  {
    title: tx("Identidad en este repositorio"),
    fields: [
      { key: "user.name", label: tx("Nombre"), kind: "text", placeholder: tx("Tu nombre") },
      { key: "user.email", label: tx("Correo"), kind: "text", placeholder: "tu@correo.com" },
    ],
  },
  {
    title: tx("Firma de commits"),
    fields: [
      { key: "commit.gpgsign", label: tx("Firmar commits"), kind: "select", options: bool },
      { key: "tag.gpgsign", label: tx("Firmar tags"), kind: "select", options: bool },
      { key: "gpg.format", label: tx("Formato de firma"), kind: "select", options: [inherit, { value: "openpgp", label: tx("GPG (openpgp)") }, { value: "ssh", label: "SSH" }, { value: "x509", label: "x509" }] },
      { key: "user.signingkey", label: tx("Clave de firma"), kind: "text", placeholder: tx("ID de clave GPG o ruta a clave pública SSH") },
    ],
  },
  {
    title: tx("Comportamiento"),
    fields: [
      { key: "pull.rebase", label: "pull.rebase", kind: "select", options: [inherit, { value: "true", label: tx("Rebase") }, { value: "false", label: tx("Merge") }, { value: "merges", label: tx("Rebase conservando merges") }] },
      { key: "core.autocrlf", label: "core.autocrlf", kind: "select", options: [inherit, { value: "true", label: tx("true (CRLF al extraer)") }, { value: "input", label: tx("input (LF al confirmar)") }, { value: "false", label: "false" }] },
      { key: "commit.template", label: tx("Plantilla de commit"), kind: "text", placeholder: tx("Ruta del archivo de plantilla"), hint: tx("Precarga el resumen y la descripción en la caja de commit.") },
    ],
  },
];

export default function RepoSettingsModal({ onClose }: ToolProps) {
  const repoPath = useRepoPath();
  const cfg = useLoad<ConfigEntry[]>(() => rd("get_repo_config", { repoPath }), [repoPath]);
  const remotes = useLoad<RemoteInfo[]>(() => rd("list_remotes", { repoPath }), [repoPath]);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const byKey = useMemo(() => new Map((cfg.data ?? []).map((e) => [e.key, e])), [cfg.data]);
  useEffect(() => {
    if (cfg.data) setVals(Object.fromEntries(cfg.data.map((e) => [e.key, e.local ?? ""])));
  }, [cfg.data]);

  const changed = (cfg.data ?? []).filter((e) => (vals[e.key] ?? "") !== (e.local ?? ""));
  const save = async () => {
    setBusy(true);
    const st = useRepoStore.getState();
    for (const e of changed) {
      const v = (vals[e.key] ?? "").trim();
      if ((await st.act("set_repo_config", { key: e.key, value: v === "" ? null : v })) === undefined) break;
    }
    setBusy(false);
    cfg.reload();
    st.toast(tx("Configuración del repositorio guardada"), "info");
  };

  return (
    <Modal title={tx("Ajustes del repositorio")} icon={<Settings2 size={15} />} onClose={onClose} width={640}
      footer={<><Btn onClick={onClose}>{tx("Cerrar")}</Btn><Btn variant="primary" onClick={save} busy={busy} disabled={changed.length === 0}>{tx("Guardar")}{changed.length > 0 && ` (${changed.length})`}</Btn></>}>
      {cfg.loading && !cfg.data && <Spinner />}
      {cfg.error && <ErrorBox>{cfg.error}</ErrorBox>}
      {cfg.data && GROUPS.map((g) => (
        <section key={g.title} className="space-y-3 animate-fade-in">
          <SectionTitle>{g.title}</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            {g.fields.map((f) => {
              const eff = byKey.get(f.key)?.effective;
              const hint = f.hint ?? (eff && !(vals[f.key] ?? "") ? `Valor efectivo: ${eff}` : undefined);
              return (
                <Field key={f.key} label={f.label} hint={hint}>
                  {f.kind === "text"
                    ? <input className={inputCls} value={vals[f.key] ?? ""} placeholder={eff ?? f.placeholder} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
                    : <Select value={vals[f.key] ?? ""} options={f.options} onChange={(v) => setVals({ ...vals, [f.key]: v })} />}
                </Field>
              );
            })}
          </div>
        </section>
      ))}
      <section className="space-y-2">
        <SectionTitle>{tx("Remotos")}</SectionTitle>
        {remotes.data?.length === 0 && <Empty>{tx("Sin remotos.")}</Empty>}
        {remotes.data?.map((r) => (
          <div key={r.name} className="flex items-center gap-3 rounded-md border border-line bg-panel px-3 py-1.5">
            <span className="w-20 shrink-0 font-semibold text-gray-100">{r.name}</span>
            <span className="truncate font-mono text-[13px] text-gray-400" title={r.fetchUrl}>{r.fetchUrl}</span>
          </div>
        ))}
      </section>
    </Modal>
  );
}
