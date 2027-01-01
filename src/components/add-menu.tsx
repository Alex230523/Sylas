"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "./dialog";
import Link from "./link";
import { ActionDone } from "./use-action";

/**
 * Le bouton « + Ajouter » d'une page et les fenêtres de saisie (1er janvier 2027).
 *
 * Demande d'Alex : une page montre des synthèses, pas des formulaires. Chaque
 * formulaire qui était posé dans la page s'ouvre maintenant dans une petite
 * fenêtre, depuis un seul bouton « + Ajouter » en haut de la page (un menu
 * quand il y a plusieurs choses à ajouter) ou depuis le bouton « Modifier »
 * d'une ligne. Les formulaires eux-mêmes ne changent pas : aucune
 * fonctionnalité n'est retirée, seule leur place change.
 *
 * Une fenêtre se ferme seule quand son formulaire a réussi (le message de
 * confirmation s'affiche alors à côté du bouton), sauf `keepOpen` : une
 * fenêtre qui porte plusieurs gestes (modifier, réassortir, supprimer) reste
 * ouverte et montre la confirmation à l'intérieur, comme avant.
 */
type Window = {
  /** Titre de la fenêtre. */
  title: string;
  subtitle?: ReactNode;
  /** Fenêtre large : formulaires à plusieurs colonnes. */
  wide?: boolean;
  keepOpen?: boolean;
  content: ReactNode;
};

export type AddEntry = ({ id: string; label: string } & Window) | { id: string; label: string; href: string };

function FormWindow({
  open,
  onClose,
  onDone,
  window: w,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (notice: string) => void;
  window: Window;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={w.title} subtitle={w.subtitle} wide={w.wide}>
      <ActionDone.Provider value={w.keepOpen ? null : onDone}>{w.content}</ActionDone.Provider>
    </Dialog>
  );
}

export function AddMenu({ entries, label = "Ajouter" }: { entries: AddEntry[]; label?: string }) {
  const [menu, setMenu] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [menu]);

  // Un lien d'une autre page visait le formulaire par son ancre (« /voyages#nouveau ») : maintenant que le
  // formulaire est dans une fenêtre, l'ancre ouvre la fenêtre. Si la page a gardé un bloc de ce nom, c'est lui
  // que le lien vise, et rien ne s'ouvre.
  const ids = entries.filter((entry) => "content" in entry).map((entry) => entry.id);
  const anchors = ids.join(" ");
  useEffect(() => {
    const fromAnchor = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (id && anchors.split(" ").includes(id) && !document.getElementById(id)) setActive(id);
    };
    fromAnchor();
    window.addEventListener("hashchange", fromAnchor);
    return () => window.removeEventListener("hashchange", fromAnchor);
  }, [anchors]);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      event.preventDefault();
      setMenu(false);
      button.current?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setMenu(false);
    }
  };

  const open = (id: string) => {
    setMenu(false);
    setNotice("");
    setActive(id);
  };
  const windows = entries.filter((entry): entry is { id: string; label: string } & Window => "content" in entry);
  const only = entries.length === 1 ? entries[0]! : null;

  return (
    <div className="add-menu" ref={root}>
      {notice && (
        <span role="status" className="tiny soft add-menu-notice">
          {notice}
        </span>
      )}
      {only && "href" in only ? (
        <Link className="btn primary" href={only.href}>
          + {only.label}
        </Link>
      ) : (
        <button
          ref={button}
          type="button"
          className="btn primary"
          aria-haspopup={only ? "dialog" : "menu"}
          aria-expanded={only ? undefined : menu}
          onClick={() => (only ? open(only.id) : setMenu((shown) => !shown))}
        >
          + {only ? only.label : label}
        </button>
      )}
      {menu && (
        <div ref={list} className="context-menu enter-menu add-menu-list" role="menu" aria-label={label} onKeyDown={move}>
          {entries.map((entry) =>
            "href" in entry ? (
              <Link key={entry.id} role="menuitem" tabIndex={-1} href={entry.href} onClick={() => setMenu(false)}>
                {entry.label}
              </Link>
            ) : (
              <button key={entry.id} type="button" role="menuitem" tabIndex={-1} onClick={() => open(entry.id)}>
                {entry.label}
              </button>
            ),
          )}
        </div>
      )}
      {windows.map((entry) => (
        <FormWindow
          key={entry.id}
          open={active === entry.id}
          onClose={() => setActive(null)}
          onDone={(done) => {
            setNotice(done);
            setActive(null);
          }}
          window={entry}
        />
      ))}
    </div>
  );
}

/**
 * Le bouton d'une ligne (« Modifier », « Notes »…) qui ouvre le formulaire de
 * cette ligne dans une fenêtre, à la place d'un formulaire déplié sous elle.
 */
export function DialogButton({
  label,
  hidden,
  className = "btn small",
  children,
  ...window
}: {
  label: string;
  /** Suite du nom pour les lecteurs d'écran (« : Tétanos »), pour distinguer les boutons d'une liste. */
  hidden?: string;
  className?: string;
  children: ReactNode;
} & Omit<Window, "content">) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        onClick={() => {
          setNotice("");
          setOpen(true);
        }}
      >
        {label}
        {hidden && <span className="sr">{hidden}</span>}
      </button>
      {notice && (
        <span role="status" className="tiny soft">
          {notice}
        </span>
      )}
      <FormWindow
        open={open}
        onClose={() => setOpen(false)}
        onDone={(done) => {
          setNotice(done);
          setOpen(false);
        }}
        window={{ ...window, content: children }}
      />
    </>
  );
}
