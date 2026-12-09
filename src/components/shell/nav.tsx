"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { currentPage, moduleOf, SITE } from "./sitemap";

/**
 * Navigation principale : le cockpit, puis six sections qui s'ouvrent en
 * menu déroulant (modules et leurs pages). La section de la page courante
 * est marquée ; le menu se ferme au choix d'une page, sur Échap ou en
 * cliquant ailleurs.
 */
export function Nav({ unread }: { unread: number }) {
  const pathname = usePathname();
  const here = moduleOf(pathname);
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  // Une page choisie ferme le menu (le lien a déjà mené ailleurs).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(null);
  }

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      buttons.current.get(open)?.focus();
      setOpen(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const section = SITE.find((s) => s.id === open) ?? null;
  return (
    <nav className="nav-shell" aria-label="Navigation principale" ref={root}>
      <div className="nav">
        <Link href="/" aria-current={pathname === "/" ? "page" : undefined}>
          Cockpit
          {unread > 0 && (
            <span className="count" aria-label={`${unread} notification${unread > 1 ? "s" : ""} non lue${unread > 1 ? "s" : ""}`}>
              {unread}
            </span>
          )}
        </Link>
        {SITE.map((s) => (
          <button
            key={s.id}
            type="button"
            ref={(el) => {
              if (el) buttons.current.set(s.id, el);
              else buttons.current.delete(s.id);
            }}
            className="nav-section"
            aria-expanded={open === s.id}
            aria-controls={`nav-${s.id}`}
            data-active={here?.section.id === s.id || undefined}
            onClick={() => setOpen(open === s.id ? null : s.id)}
          >
            {s.label}
            {here?.section.id === s.id && <span className="sr"> (section de la page)</span>}
            <span className="nav-caret" aria-hidden="true">
              ▾
            </span>
          </button>
        ))}
      </div>
      {section && (
        <div className="nav-panel" id={`nav-${section.id}`}>
          <ul className="nav-modules">
            {section.modules.map((m) => (
              <li key={m.id}>
                <Link className="nav-module" href={m.href} aria-current={here?.module.id === m.id ? "true" : undefined}>
                  {m.label}
                </Link>
                {m.pages.length > 1 && (
                  <ul className="nav-pages">
                    {m.pages.map((p) => (
                      <li key={p.href}>
                        <Link href={p.href}>{p.label}</Link>
                        {p.parts && (
                          <ul className="nav-parts" aria-label={`${p.label} : vues`}>
                            {p.parts.map((part) => (
                              <li key={part.href}>
                                <Link href={part.href}>{part.label}</Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  );
}

/** Onglets du module de la page courante (s'il en a plusieurs), sous le menu : on change de page sans rouvrir le menu. */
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
