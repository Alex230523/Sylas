"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type KeyboardEvent } from "react";
import { Clock } from "./clock";
import { CommandPalette } from "./command-palette";
import { currentPage, moduleOf, QUICK_LINKS, SITE } from "./sitemap";

/**
 * Menu latéral : fixe à gauche sur ordinateur (il reste en place quand la page
 * défile), replié derrière un bouton « Menu » sur téléphone. En haut, la
 * recherche ⌘K et les entrées du quotidien ; en dessous, les sections, qui se
 * déplient en place (la section de la page courante est ouverte d'office) ;
 * en bas, l'état de SYLAS et l'heure.
 */
export function SideNav({ unread, privateAccess, now }: { unread: number; privateAccess: boolean; now: string }) {
  const pathname = usePathname();
  const here = moduleOf(pathname);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(here ? [here.section.id] : []));
  const [menuOpen, setMenuOpen] = useState(false);

  // Une nouvelle page ferme le menu du téléphone et ouvre la section où l'on arrive.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMenuOpen(false);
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
    const item = (event.target as HTMLElement).closest<HTMLElement>("li[data-section]");
    const id = item?.dataset.section;
    if (!item || !id || !open.has(id)) return;
    event.preventDefault();
    toggle(id);
    item.querySelector<HTMLButtonElement>("button")?.focus();
  };

  // Le mode concentration occupe tout l'écran : pas de menu, pas de ⌘K, rien à côté.
  if (pathname === "/concentration") return null;

  return (
    <aside className="side">
      <div className="side-top">
        <Link href="/" className="side-brand">
          <span className="side-orb" aria-hidden="true" />
          SYLAS
        </Link>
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
            {QUICK_LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="side-link"
                  aria-current={(link.href === "/" ? pathname === "/" : pathname.startsWith(link.href)) ? "page" : undefined}
                >
                  {link.label}
                  {link.href === "/" && unread > 0 && (
                    <span className="count" aria-label={`${unread} notification${unread > 1 ? "s" : ""} non lue${unread > 1 ? "s" : ""}`}>
                      {unread}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <p className="side-label">Domaines</p>
          <ul className="side-list">
            {SITE.map((section) => {
              const expanded = open.has(section.id);
              return (
                <li key={section.id} data-section={section.id}>
                  <button
                    type="button"
                    className="side-link side-section"
                    aria-expanded={expanded}
                    aria-controls={`side-${section.id}`}
                    data-active={here?.section.id === section.id || undefined}
                    onClick={() => toggle(section.id)}
                  >
                    {section.label}
                    {here?.section.id === section.id && <span className="sr"> (section de la page)</span>}
                    <span className="side-caret" aria-hidden="true">
                      {expanded ? "▾" : "▸"}
                    </span>
                  </button>
                  {expanded && (
                    <ul className="side-modules" id={`side-${section.id}`}>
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
          <Link href="/reglages/systeme" className="side-status">
            <span className="dot" aria-hidden="true" />
            Base en ligne
          </Link>
          <span className="side-status">
            <span className="dot" data-status={privateAccess ? "ok" : "unknown"} aria-hidden="true" />
            {privateAccess ? "Tailscale" : "Accès local"}
          </span>
          <Clock initial={now} />
        </div>
      </div>
    </aside>
  );
}

/** Onglets du module de la page courante (s'il en a plusieurs), en haut du contenu. */
export function ModuleTabs() {
  const pathname = usePathname();
  const here = moduleOf(pathname);
  if (!here || here.module.pages.length < 2) return null;
  const current = currentPage(here.module, pathname);
  return (
    <nav className="tabs module-tabs" aria-label={here.module.label}>
      {here.module.pages.map((page) => (
        <Link key={page.href} href={page.href} aria-current={page === current ? "page" : undefined}>
          {page.label}
        </Link>
      ))}
    </nav>
  );
}
