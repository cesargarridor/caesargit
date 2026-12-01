import { ArrowRight, Minus, Pencil, Plus, TriangleAlert } from "lucide-react";
import { statusColor } from "./fileUtils";

/** Icono de estado de un archivo como en GitKraken: ✎ modificado, + añadido, − borrado, → renombrado. */
export function StatusIcon({ status, size = 16 }: { status: string; size?: number }) {
  const c = status.charAt(0);
  const cls = `shrink-0 ${statusColor(c)}`;
  if (c === "A" || c === "?") return <Plus size={size} strokeWidth={2.75} className={cls} />;
  if (c === "D") return <Minus size={size} strokeWidth={2.75} className={cls} />;
  if (c === "R" || c === "C") return <ArrowRight size={size} strokeWidth={2.5} className={cls} />;
  if (c === "U") return <TriangleAlert size={size - 1} className={cls} />;
  return <Pencil size={size - 2} strokeWidth={2.25} className={cls} />;
}
