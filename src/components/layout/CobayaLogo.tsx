import { useEffect, useRef, useState } from "react";
import logo from "../../assets/logo.png";

const SAYS = ["cuy cuy", "cuy cuy cuy", "cuy cuy y tal", "cuiii cuy", "cuy cuy~", "cuy cuy cuy cuy"];
const CLICK_SAYS = ["¡cuy!", "cuy cuy y tal", "¡cuy cuy cuy!"];

/** Cobaya del logo: se deja acariciar (pasa el ratón por encima), ronronea, suelta corazones y dice «cuy cuy». */
export function CobayaLogo({ size = 40 }: { size?: number }) {
  const [petting, setPetting] = useState(false);
  const [shades, setShades] = useState(false);
  const [bump, setBump] = useState(0);
  const [say, setSay] = useState<string | null>(null);
  const [hearts, setHearts] = useState<number[]>([]);
  const acc = useRef(0);
  const last = useRef<{ x: number; y: number } | null>(null);
  const since = useRef(0);
  const idle = useRef<number>();
  const sayT = useRef<number>();
  const nextHeart = useRef(0);
  const clicks = useRef<number[]>([]);

  const speak = (t: string, ms = 1600) => {
    setSay(t);
    window.clearTimeout(sayT.current);
    sayT.current = window.setTimeout(() => setSay(null), ms);
  };
  useEffect(() => () => { window.clearTimeout(idle.current); window.clearTimeout(sayT.current); }, []);

  const onMove = (e: React.PointerEvent) => {
    const p = { x: e.clientX, y: e.clientY };
    if (last.current) acc.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
    last.current = p;
    if (acc.current > 40) {
      if (!petting) { setPetting(true); since.current = Date.now(); speak(SAYS[Math.floor(Math.random() * SAYS.length)]); }
      if (!shades && Date.now() - since.current > 3500) { setShades(true); speak("cuy cuy (modo chill)", 2200); }
      if (acc.current > nextHeart.current) {
        nextHeart.current = acc.current + 70;
        const id = Date.now() + Math.random();
        setHearts((h) => [...h.slice(-5), id]);
        window.setTimeout(() => setHearts((h) => h.filter((x) => x !== id)), 1200);
      }
    }
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => { setPetting(false); setShades(false); acc.current = 0; nextHeart.current = 0; }, 900);
  };

  const onClick = () => {
    const now = Date.now();
    clicks.current = [...clicks.current.filter((t) => now - t < 1200), now];
    setBump((b) => b + 1);
    speak(clicks.current.length >= 4 ? "¡cuy cuy cuy cuy cuy!" : CLICK_SAYS[Math.floor(Math.random() * CLICK_SAYS.length)]);
  };

  return (
    <span
      className="cobaya-wrap relative inline-block cursor-pointer select-none"
      style={{ width: size, height: size }}
      onPointerMove={onMove}
      onPointerLeave={() => { last.current = null; }}
      onClick={onClick}
    >
      <img
        key={bump}
        src={logo} width={size} height={size} alt="" draggable={false}
        className={`rounded-md ${petting ? "cobaya-purr" : ""} ${bump ? "cobaya-hop" : ""}`}
        style={{ imageRendering: "pixelated" }}
      />
      {shades && <span className="pointer-events-none absolute left-1/2 top-[34%] -translate-x-1/2 text-[15px] leading-none">🕶️</span>}
      {hearts.map((id, i) => (
        <span key={id} className="cobaya-heart pointer-events-none absolute text-[13px] leading-none text-red-400" style={{ left: 4 + ((i * 11) % (size - 10)), top: 0 }}>♥</span>
      ))}
      {say && (
        <span className="cobaya-say pointer-events-none absolute left-full top-0 z-50 ml-2 whitespace-nowrap rounded-md border border-line bg-elev px-2 py-1 text-xs font-medium text-gray-100 shadow">
          {say}
        </span>
      )}
    </span>
  );
}
