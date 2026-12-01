import React from "react";
import { useUpdater } from "../../lib/updater";
import cobaya from "../../assets/animals/cobaya-caesargit.png";

import { tx } from "../../lib/i18n";
/** Pantalla completa mientras se actualiza: la cobaya de CaesarGit, la versión y una barra de progreso.
 *  Va por encima de todo (menús, diálogos, avisos) para que no se pueda tocar nada a medias. En Windows el instalador cierra
 *  la app al terminar la descarga y la vuelve a abrir sola; la ventana del instalador usa el mismo arte (ver scripts/installer-art.py). */
const UpdateOverlay: React.FC = () => {
  const { installing, progress, available, current } = useUpdater();
  if (!installing) return null;

  const downloading = progress !== null && progress < 100;
  const label =
    progress === null
      ? tx("Preparando la descarga…")
      : downloading
        ? `Descargando la nueva versión… ${progress}%`
        : tx("Instalando… CaesarGit se reiniciará solo");

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-5 bg-app text-gray-200"
      style={{ animation: "cgFade .25s ease-out" }}
    >
      <style>{tx("\n        @keyframes cgFade{from{opacity:0}to{opacity:1}}\n        @keyframes cgHop{0%,100%{transform:translateY(0) scale(1.05,.95)}50%{transform:translateY(-16px) scale(.97,1.04)}}\n        @keyframes cgShadow{0%,100%{transform:scaleX(1);opacity:.35}50%{transform:scaleX(.65);opacity:.15}}\n        @keyframes cgSlide{from{transform:translateX(-110%)}to{transform:translateX(330%)}}\n        @media (prefers-reduced-motion: reduce){.cg-anim{animation:none!important}}\n      ")}</style>

      <div className="flex flex-col items-center">
        <img
          src={cobaya}
          alt=""
          draggable={false}
          className="cg-anim h-32 w-32 rounded-2xl"
          style={{ imageRendering: "pixelated", animation: "cgHop .9s ease-in-out infinite" }}
        />
        <div
          className="cg-anim mt-2 h-2 w-24 rounded-full bg-black"
          style={{ animation: "cgShadow .9s ease-in-out infinite" }}
        />
      </div>

      <div className="text-center">
        <h1 className="text-lg font-semibold text-gray-100">{tx("Actualizando CaesarGit")}</h1>
        <p className="mt-1 text-xs text-gray-400">
          {current ? `v${current} → ` : ""}v{available?.version ?? "…"}
        </p>
      </div>

      <div className="h-2 w-72 overflow-hidden rounded-full bg-line">
        {downloading ? (
          <div className="h-full rounded-full bg-amber transition-[width] duration-200" style={{ width: `${progress}%` }} />
        ) : (
          <div className="cg-anim h-full w-1/3 rounded-full bg-amber" style={{ animation: "cgSlide 1.1s ease-in-out infinite" }} />
        )}
      </div>

      <p className="text-sm text-gray-300">{label}</p>
      <p className="text-[12px] text-gray-500">{tx("No cierres CaesarGit. Tus repositorios no se tocan.")}</p>
    </div>
  );
};

export default UpdateOverlay;
