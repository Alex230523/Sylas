"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ScrollTabs } from "../scroll-tabs";
import { api } from "../use-api";
import { RailIcon } from "./rail-icons";
import { Clock } from "./clock";
import { CommandPalette } from "./command-palette";
import { useIntendedPathname } from "./intended-path";
import { currentPage, moduleOf, QUICK_LINKS, SITE } from "./sitemap";

/**
 * Menu latéral : fixe à gauche sur ordinateur (il reste en place quand la page
 * défile), replié derrière un bouton « Menu » sur téléphone. En haut, la
 * recherche ⌘K et les entrées du quotidien (avec les notifications non lues et
 * les mails à traiter) ; un fin séparateur ; les sections, qui se déplient en
 * place (la section de la page courante est ouverte d'office) ; en bas, l'état
 * de SYLAS et l'heure. Plan unique, étape 02 : plus de titre « Domaines »
 * isolé, plus de section « Organisation » ni de Projets en double.
 */
export function SideNav({
  unread,
  toProcess,
  messages,
  privateAccess,
  now,
  rail = "compact",
}: {
  unread: number;
  /** Mails à traiter ; null quand le compte n'a pas pu se faire (la page reste utilisable). */
  toProcess: number | null;
  messages: number | null;
  privateAccess: boolean;
  now: string;
  /** Communication V7 (M4) : menu compact (rail de 72 px, pictogrammes) ou déplié (environ 216 px). */
  rail?: "compact" | "expanded";
}) {
  // Le repère suit le clic tout de suite ; la page arrive ensuite (intended-path.ts).
  const pathname = useIntendedPathname();
  const realPathname = usePathname();
  const [mode, setMode] = useState(rail);
  // Rail compact sur ordinateur : une section s'ouvre en volet à côté du rail, jamais au simple survol.
  const [flyout, setFlyout] = useState<{ id: string; top: number; left: number } | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  // Au-delà de 1024 px, le menu est un rail ; en deçà, la barre du haut et son menu complet, quel que soit le mode.
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const railed = desktop && mode === "compact";
  const compact = () => railed;
  // Infobulle du rail compact : au survol après 400 ms (pas d'éclair en traversant le rail), tout de suite au clavier.
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const tipTimer = useRef<number | undefined>(undefined);
  const showTip = (target: EventTarget | null, delay: number) => {
    window.clearTimeout(tipTimer.current);
    const element = target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;
    if (!railed || !element || flyout) return setTip(null);
    const box = element.getBoundingClientRect();
    const next = { text: element.dataset.tip ?? "", top: box.top + box.height / 2, left: box.right + 12 };
    if (delay === 0) setTip(next);
    else tipTimer.current = window.setTimeout(() => setTip(next), delay);
  };
  const hideTip = () => {
    window.clearTimeout(tipTimer.current);
    setTip(null);
  };
  // Le volet reste dans l'écran : ouvert près du bas, il remonte jusqu'à tenir (il défile au-delà).
  const flyoutRef = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const element = flyoutRef.current;
    if (!flyout || !element) return;
    const fits = window.innerHeight - 12 - element.offsetHeight;
    if (flyout.top > fits) element.style.top = `${Math.max(12, fits)}px`;
  }, [flyout]);
  useEffect(() => {
    if (!flyout) return;
    const close = (event: MouseEvent) => {
      if (!asideRef.current?.contains(event.target as Node)) setFlyout(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [flyout]);
  const switchMode = () => {
    const next = mode === "compact" ? "expanded" : "compact";
    setMode(next);
    setFlyout(null);
    // Le changement se voit tout de suite ; il est mémorisé ensuite (un échec ne défait pas l'écran).
    document.documentElement.dataset.rail = next;
    void api("/api/reglages/apparence", { body: { rail: next } }).catch(() => undefined);
  };
  const here = moduleOf(pathname);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(here ? [here.section.id] : []));
  const [menuOpen, setMenuOpen] = useState(false);

  // Une nouvelle page ferme le menu du téléphone et ouvre la section où l'on arrive.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMenuOpen(false);
    setFlyout(null);
    if (here && !open.has(here.section.id)) setOpen(new Set([...open, here.section.id]));
  }

  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };

  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    if (flyout) {
      event.preventDefault();
      document.querySelector<HTMLButtonElement>(`li[data-section="${flyout.id}"] > button`)?.focus();
      setFlyout(null);
      return;
    }
    const item = (event.target as HTMLElement).closest<HTMLElement>("li[data-section]");
    const id = item?.dataset.section;
    if (!item || !id || !open.has(id)) return;
    event.preventDefault();
    toggle(id);
    item.querySelector<HTMLButtonElement>("button")?.focus();
  };

  // Le mode concentration occupe tout l'écran : pas de menu, pas de ⌘K, rien à côté.
  // Le mode concentration cache le menu : seulement une fois la page vraiment arrivée.
  if (realPathname === "/concentration") return null;

  return (
    <>
      <aside
        className="side"
        ref={asideRef}
        onPointerOver={(event) => event.pointerType === "mouse" && showTip(event.target, 400)}
        onPointerLeave={hideTip}
        onFocus={(event) => (event.target as HTMLElement).matches(":focus-visible") && showTip(event.target, 0)}
        onBlur={hideTip}
        onClick={hideTip}
      >
        <div className="side-top">
          <Link href="/" className="side-brand" aria-label="SYLAS, Aujourd'hui">
            <span className="side-orb" aria-hidden="true" />
            <span className="side-label">SYLAS</span>
          </Link>
          <button
            type="button"
            className="side-rail-toggle"
            aria-pressed={mode === "expanded"}
            aria-label={mode === "compact" ? "Déplier le menu" : "Replier le menu"}
            data-tip={mode === "compact" ? "Déplier le menu" : "Replier le menu"}
            onClick={switchMode}
          >
            <RailIcon name={mode === "compact" ? "expand" : "collapse"} />
          </button>
          <button
            type="button"
            className="side-toggle btn small"
            aria-expanded={menuOpen}
            aria-controls="side-body"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            Menu
          </button>
        </div>
        <div className="side-body" id="side-body" data-open={menuOpen || undefined}>
          <CommandPalette />
          {/* Échap replie la section où se trouve le focus et rend le focus à son bouton. */}
          <nav aria-label="Navigation principale" onKeyDown={closeOnEscape}>
            <ul className="side-list">
              {QUICK_LINKS.map((link) => {
                const count =
                  link.count === "notifications"
                    ? unread
                    : link.count === "mails"
                      ? (toProcess ?? 0)
                      : link.count === "messages"
                        ? (messages ?? 0)
                        : 0;
                const active =
                  link.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(link.href) || (link.href === "/hub" && pathname.startsWith("/projets/"));
                return (
                  <li key={link.href}>
                    <Link href={link.href} className="side-link" aria-current={active ? "page" : undefined} data-tip={link.label}>
                      <RailIcon name={link.href} />
                      <span className="side-label">{link.label}</span>
                      {count > 0 && (
                        <span className="count" aria-label={countLabel(link.count!, count)}>
                          {count}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
            {/* Un fin trait, purement décoratif, entre le quotidien et les sections : pas de titre isolé. */}
            <hr className="side-sep" aria-hidden="true" />
            <ul className="side-list">
              {SITE.map((section) => {
                const floating = flyout?.id === section.id;
                const expanded = railed ? floating : open.has(section.id);
                return (
                  <li key={section.id} data-section={section.id}>
                    <button
                      type="button"
                      className="side-link side-section"
                      aria-expanded={expanded}
                      aria-controls={`side-${section.id}`}
                      data-active={here?.section.id === section.id || undefined}
                      data-tip={section.label}
                      onClick={(event) => {
                        if (compact()) {
                          const box = event.currentTarget.getBoundingClientRect();
                          setFlyout(floating ? null : { id: section.id, top: Math.max(8, box.top - 8), left: box.right + 10 });
                          return;
                        }
                        toggle(section.id);
                      }}
                    >
                      <RailIcon name={section.id} />
                      <span className="side-label">{section.label}</span>
                      {here?.section.id === section.id && <span className="sr"> (section de la page)</span>}
                      <span className="side-caret" aria-hidden="true">
                        {expanded ? "▾" : "▸"}
                      </span>
                    </button>
                    {expanded && (
                      <ul
                        className="side-modules"
                        id={`side-${section.id}`}
                        ref={floating ? flyoutRef : undefined}
                        data-flyout={floating || undefined}
                        aria-label={floating ? section.label : undefined}
                        style={floating ? { top: flyout.top, left: flyout.left } : undefined}
                      >
                        {section.modules.map((mod) => {
                          const current = here?.module.id === mod.id;
                          const page = current ? currentPage(mod, pathname) : null;
                          return (
                            <li key={mod.id}>
                              <Link href={mod.href} className="side-module" aria-current={current ? "true" : undefined}>
                                {mod.label}
                              </Link>
                              {mod.pages
                                .filter((p) => p.parts)
                                .map((p) => (
                                  <ul key={p.href} className="side-parts" aria-label={`${mod.label} · ${p.label}`}>
                                    {p.parts!.map((part) => (
                                      <li key={part.href}>
                                        <Link href={part.href} aria-current={page === p && part.href === p.href ? "page" : undefined}>
                                          {part.label}
                                        </Link>
                                      </li>
                                    ))}
                                  </ul>
                                ))}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="side-foot">
            <Link href="/reglages/systeme" className="side-status" data-tip="Base en ligne">
              <span className="dot" aria-hidden="true" />
              <span className="side-label">Base en ligne</span>
            </Link>
            <span className="side-status" data-tip={privateAccess ? "Tailscale" : "Accès local"}>
              <span className="dot" data-status={privateAccess ? "ok" : "unknown"} aria-hidden="true" />
              <span className="side-label">{privateAccess ? "Tailscale" : "Accès local"}</span>
            </span>
            {/* Lot 19 : la copie gardée sur l'appareil, lisible et modifiable sans réseau. */}
            <Link href="/hors-ligne" className="side-status" prefetch={false} data-tip="Copie hors ligne">
              <span aria-hidden="true">⇣</span>
              <span className="side-label">Copie hors ligne</span>
            </Link>
            <Clock initial={now} />
          </div>
        </div>
        {tip && (
          <div className="rail-tip" aria-hidden="true" style={{ top: tip.top, left: tip.left }}>
            {tip.text}
          </div>
        )}
      </aside>
      <TabBar
        pathname={pathname}
        unread={unread}
        toProcess={toProcess}
        menuOpen={menuOpen}
        onMenu={() => {
          // Le menu s'ouvre en haut de la page : on y remonte pour le voir.
          if (!menuOpen) window.scrollTo({ top: 0, behavior: "smooth" });
          setMenuOpen(!menuOpen);
        }}
      />
    </>
  );
}

function countLabel(kind: "notifications" | "mails" | "messages", n: number): string {
  const s = n > 1 ? "s" : "";
  if (kind === "messages") return `${n} échange${s} à traiter`;
  return kind === "notifications" ? `${n} notification${s} non lue${s}` : `${n} mail${s} à traiter`;
}

const ICONS = {
  today: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  agenda: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  inbox: (
    <>
      <path d="M3 13l3-8h12l3 8v6H3z" />
      <path d="M3 13h5l1 3h6l1-3h5" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
};

function TabIcon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  );
}

/**
 * Barre d'onglets du téléphone (maquette « Sur iPhone ») : Aujourd'hui,
 * Agenda, le « + » qui mène à la capture, les mails à traiter et le menu
 * complet. Cachée au-delà de 700 px, où le menu latéral suffit.
 */
function TabBar({
  pathname,
  unread,
  toProcess,
  menuOpen,
  onMenu,
}: {
  pathname: string;
  unread: number;
  toProcess: number | null;
  menuOpen: boolean;
  onMenu: () => void;
}) {
  const tab = (href: string, label: string, icon: keyof typeof ICONS, active: boolean) => (
    <Link href={href} className="tabbar-item" aria-current={active ? "page" : undefined}>
      <TabIcon name={icon} />
      {label}
      {href === "/" && unread > 0 && <span className="sr"> ({unread} non lues)</span>}
      {href === "/mails" && !!toProcess && <span className="sr"> ({countLabel("mails", toProcess)})</span>}
    </Link>
  );
  return (
    <nav className="tabbar" aria-label="Raccourcis du téléphone">
      {tab("/", "Aujourd'hui", "today", pathname === "/")}
      {tab("/agenda", "Agenda", "agenda", pathname.startsWith("/agenda"))}
      <Link href="/#capture" className="tabbar-add" aria-label="Capturer une tâche ou une idée">
        <span aria-hidden="true">+</span>
      </Link>
      {tab("/mails", "À traiter", "inbox", pathname.startsWith("/mails"))}
      <button type="button" className="tabbar-item" aria-expanded={menuOpen} aria-controls="side-body" onClick={onMenu}>
        <TabIcon name="menu" />
        Tout
      </button>
    </nav>
  );
}

/** Onglets du module de la page courante (s'il en a plusieurs), en haut du contenu. */
export function ModuleTabs() {
  // Les onglets sont ceux du module affiché ; dans ce module, le repère suit le clic tout de suite.
  const realPathname = usePathname();
  const intended = useIntendedPathname();
  const here = moduleOf(realPathname);
  if (!here || here.module.pages.length < 2) return null;
  const current = currentPage(here.module, moduleOf(intended)?.module === here.module ? intended : realPathname);
  return (
    <ScrollTabs className="module-tabs" label={here.module.label}>
      {here.module.pages.map((page) => (
        <Link key={page.href} href={page.href} aria-current={page === current ? "page" : undefined}>
          {page.label}
        </Link>
      ))}
    </ScrollTabs>
  );
}
