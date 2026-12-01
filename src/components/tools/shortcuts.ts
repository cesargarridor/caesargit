import { tx } from "../../lib/i18n";
export interface ShortcutGroup { title: string; items: { keys: string; label: string }[] }

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

/** Convierte "Mod+Shift+K" a la notación de la plataforma. */
export function fmtKeys(k: string): string {
  const map: Record<string, string> = isMac
    ? { Mod: "⌘", Shift: "⇧", Alt: "⌥", Ctrl: "⌃", Enter: "↵", Plus: "+", Minus: "-", Up: "↑", Down: "↓", Left: "←", Right: "→", Esc: "Esc" }
    : { Mod: "Ctrl", Shift: "Shift", Alt: "Alt", Ctrl: "Ctrl", Enter: "Enter", Plus: "+", Minus: "-", Up: "↑", Down: "↓", Left: "←", Right: "→", Esc: "Esc" };
  return k.split("+").map((p) => map[p] ?? p).join(isMac ? "" : "+");
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: tx("General"),
    items: [
      { keys: "Mod+K", label: tx("Paleta de comandos") }, { keys: "Mod+P", label: tx("Paleta de comandos") },
      { keys: "Mod+/", label: tx("Lista de atajos") }, { keys: "Mod+,", label: tx("Preferencias") },
      { keys: "Mod+Shift+O", label: tx("Abrir repositorio") }, { keys: "Mod+O", label: tx("Abrir repositorio") },
      { keys: "Esc", label: tx("Cerrar panel o diálogo") },
    ],
  },
  {
    title: tx("Pestañas"),
    items: [
      { keys: "Mod+T", label: tx("Nueva pestaña") }, { keys: "Mod+W", label: tx("Cerrar pestaña") },
      { keys: "Mod+1…9", label: tx("Ir a la pestaña N") }, { keys: "Ctrl+Tab", label: tx("Pestaña siguiente") },
      { keys: "Ctrl+Shift+Tab", label: tx("Pestaña anterior") },
    ],
  },
  {
    title: tx("Ramas y red"),
    items: [
      { keys: "Mod+B", label: tx("Crear rama") }, { keys: "Mod+L", label: tx("Fetch all") },
      { keys: "Mod+Z", label: tx("Deshacer última acción") }, { keys: "Mod+Shift+Z", label: tx("Rehacer") },
    ],
  },
  {
    title: tx("Commits y cambios"),
    items: [
      { keys: "Mod+Enter", label: tx("Hacer commit") }, { keys: "Mod+Shift+Enter", label: tx("Stage all y commit") },
      { keys: "Mod+Shift+M", label: tx("Foco en el mensaje de commit") },
      { keys: "S", label: tx("Stage del archivo actual") }, { keys: "U", label: tx("Unstage del archivo actual") },
      { keys: "Mod+Shift+S", label: tx("Stage de todo") }, { keys: "Mod+Shift+U", label: tx("Unstage de todo") },
      { keys: "Mod+D", label: tx("Abrir en difftool externo") },
    ],
  },
  {
    title: tx("Navegación del grafo"),
    items: [
      { keys: "J", label: tx("Commit siguiente") }, { keys: "K", label: tx("Commit anterior") },
      { keys: "H", label: tx("Panel izquierdo") }, { keys: "L", label: tx("Panel derecho") },
      { keys: "Mod+Up", label: tx("Primer commit") }, { keys: "Mod+Down", label: tx("Último commit") },
      { keys: "Mod+F", label: tx("Buscar commits") }, { keys: "Mod+Shift+H", label: tx("Buscar archivo (historial / blame)") },
    ],
  },
  {
    title: tx("Vista"),
    items: [
      { keys: "Mod+J", label: tx("Mostrar / ocultar panel izquierdo") }, { keys: "Mod+Alt+F", label: tx("Filtro del panel izquierdo") },
      { keys: "Mod+Plus", label: tx("Aumentar zoom") }, { keys: "Mod+Minus", label: tx("Reducir zoom") }, { keys: "Mod+0", label: tx("Zoom 100 %") },
      { keys: "Alt+T", label: tx("Abrir terminal") }, { keys: "Alt+O", label: tx("Abrir en el explorador de archivos") },
    ],
  },
];
