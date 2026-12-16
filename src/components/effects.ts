/**
 * Petits effets de réussite : confettis quand une tâche est faite ou une
 * proposition validée, avion de papier quand un message part.
 *
 * Tout est décoratif : un calque `aria-hidden` posé sur la page, qui ne
 * prend aucun clic et disparaît seul en une seconde. Rien ne joue quand le
 * système demande moins d'animations (`prefers-reduced-motion`), et rien ne
 * dépend d'une bibliothèque : l'API Web Animations du navigateur suffit.
 */

const COLORS = ["#1d4ed8", "#047857", "#f59e0b", "#db2777", "#7c3aed", "#0ea5e9"];

export function prefersReducedMotion(): boolean {
  return typeof window === "undefined" || !window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Calque fixe au-dessus de la page, retiré quand ses animations sont finies. */
function layer(lifetime: number): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "fx-layer";
  el.setAttribute("aria-hidden", "true");
  document.body.append(el);
  window.setTimeout(() => el.remove(), lifetime);
  return el;
}

/**
 * Un élément, ou sa place relevée au moment du clic : une case cochée ou un
 * bouton « Valider » peut quitter la page dès que l'action a réussi.
 */
export type FxTarget = Element | DOMRect | null;

const rectOf = (target: Element | DOMRect): DOMRect => ("getBoundingClientRect" in target ? target.getBoundingClientRect() : target);

function centerOf(target: Element | DOMRect): { x: number; y: number } | null {
  const r = rectOf(target);
  if (!r.width && !r.height) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Une petite gerbe de confettis qui part de l'élément (la case cochée, le bouton). */
export function confetti(target: FxTarget, count = 18): void {
  if (!target || prefersReducedMotion() || typeof Element.prototype.animate !== "function") return;
  const origin = centerOf(target);
  if (!origin) return;
  const host = layer(1300);
  for (let i = 0; i < count; i++) {
    const piece = document.createElement("span");
    piece.className = "fx-confetto";
    piece.style.left = `${origin.x}px`;
    piece.style.top = `${origin.y}px`;
    piece.style.background = COLORS[i % COLORS.length]!;
    if (i % 3 === 0) piece.style.borderRadius = "50%";
    host.append(piece);
    // Vers le haut, en éventail : de -160° à -20°, sur 40 à 90 px.
    const angle = ((-160 + Math.random() * 140) * Math.PI) / 180;
    const distance = 40 + Math.random() * 50;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance;
    const spin = (Math.random() - 0.5) * 540;
    piece.animate(
      [
        { transform: "translate(0, 0) rotate(0deg) scale(0.6)", opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${spin / 2}deg) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx * 1.15}px, ${dy + 36}px) rotate(${spin}deg) scale(0.9)`, opacity: 0 },
      ],
      { duration: 800 + Math.random() * 300, easing: "cubic-bezier(.2,.75,.35,1)", fill: "forwards" },
    );
  }
  if (target instanceof Element && target.isConnected) pop(target);
}

/** Un léger rebond de l'élément lui-même (la case qui se coche). */
export function pop(target: Element | null): void {
  if (!target || prefersReducedMotion() || typeof target.animate !== "function") return;
  target.animate([{ transform: "scale(1)" }, { transform: "scale(1.18)" }, { transform: "scale(1)" }], {
    duration: 320,
    easing: "cubic-bezier(.3,1.6,.5,1)",
  });
}

const PLANE =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M2.5 11.2 20.6 3.6c.7-.3 1.4.4 1.1 1.1l-7.6 18.1c-.3.7-1.3.7-1.5 0l-2-6.6-6.6-2c-.8-.2-.8-1.2-.1-1.5Z"/></svg>';

/** Un avion de papier s'envole du bouton : le message est parti. */
export function sendOff(target: FxTarget): void {
  if (!target || prefersReducedMotion() || typeof Element.prototype.animate !== "function") return;
  const r = rectOf(target);
  if (!r.width) return;
  const host = layer(900);
  const plane = document.createElement("span");
  plane.className = "fx-plane";
  plane.innerHTML = PLANE;
  plane.style.left = `${r.right - 14}px`;
  plane.style.top = `${r.top + r.height / 2 - 9}px`;
  host.append(plane);
  plane.animate(
    [
      { transform: "translate(0, 0) rotate(0deg) scale(0.7)", opacity: 0 },
      { transform: "translate(10px, -6px) rotate(-8deg) scale(1)", opacity: 1, offset: 0.25 },
      { transform: "translate(70px, -46px) rotate(-18deg) scale(0.8)", opacity: 0 },
    ],
    { duration: 750, easing: "cubic-bezier(.3,.6,.4,1)", fill: "forwards" },
  );
  // Le bouton marque le départ d'une onde discrète.
  if (!(target instanceof Element) || !target.isConnected) return;
  target.animate(
    [
      { boxShadow: "0 0 0 0 color-mix(in srgb, var(--accent) 35%, transparent)" },
      { boxShadow: "0 0 0 10px color-mix(in srgb, var(--accent) 0%, transparent)" },
    ],
    { duration: 550, easing: "ease-out" },
  );
}
