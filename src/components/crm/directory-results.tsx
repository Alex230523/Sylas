"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { DirectoryEntry } from "@/domains/crm/directory";
import { COLUMN_LABELS, type CardField, type ListColumn } from "@/domains/crm/catalog";
import { Avatar, Tag } from "../hud";
import { formatAgo, formatDay } from "../format";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";
import { Dialog } from "../dialog";

/**
 * Résultats de l'annuaire (Communication V7, C3) : grille de cartes ou liste compacte, sélection multiple,
 * menu d'actions sur chaque personne (clic droit, bouton « … », Maj+F10, appui long) qui cible sans ouvrir.
 * La carte ouvre la fiche complète ; ses commandes secondaires ne l'ouvrent jamais.
 */
type ListOption = { id: string; name: string };

const LONG_PRESS_MS = 550;
const dateFmt = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Brussels" });
const dayTime = new Intl.DateTimeFormat("fr-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});

export function DirectoryResults({
  people,
  total,
  layout,
  cardFields,
  columns,
  lists,
  back,
  exportBase,
}: {
  people: DirectoryEntry[];
  total: number;
  layout: "grid" | "list";
  cardFields: CardField[];
  columns: ListColumn[];
  lists: ListOption[];
  /** L'état de l'annuaire dans l'adresse, repris par la fiche pour revenir au même endroit. */
  back: string;
  /** La page d'export (« /contacts/exporter?… »), qui montre l'aperçu avant de produire le fichier. */
  exportBase: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ person: DirectoryEntry; x: number; y: number; opener: HTMLElement | null } | null>(null);
  const [bulk, setBulk] = useState<"list" | "mail" | null>(null);
  // Le groupe proposé d'abord : le premier qui existe ; « » veut dire « un nouveau ».
  const [groupChoice, setGroupChoice] = useState(lists[0]?.id ?? "");
  const { busy, error, notice, run } = useAction();

  // Même sans filtre, la fiche sait qu'elle vient de l'annuaire : elle montre la liste des voisins et y revient.
  const href = (id: string) => `/contacts/${id}?${back || "depuis=annuaire"}`;
  const toggle = (index: number, event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const id = people[index]!.id;
    setSelected((old) => {
      const next = new Set(old);
      if (event.shiftKey && anchor !== null) {
        const [from, to] = anchor < index ? [anchor, index] : [index, anchor];
        for (let i = from; i <= to; i++) next.add(people[i]!.id);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAnchor(index);
  };
  const ids = [...selected];
  const chosen = people.filter((p) => selected.has(p.id));

  const openMenu = (person: DirectoryEntry, x: number, y: number, opener: HTMLElement | null) => setMenu({ person, x, y, opener });
  const onContext = (person: DirectoryEntry) => (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    openMenu(person, event.clientX, event.clientY, event.currentTarget.querySelector<HTMLElement>(".person-more"));
  };
  const onKeys = (person: DirectoryEntry) => (event: KeyboardEvent<HTMLElement>) => {
    if ((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu") {
      event.preventDefault();
      const box = (event.target as HTMLElement).getBoundingClientRect();
      openMenu(person, box.left + 16, box.bottom, event.currentTarget.querySelector<HTMLElement>(".person-more"));
    }
  };
  // Appui long au doigt : même menu, sans ouvrir la fiche.
  const press = useRef<number | undefined>(undefined);
  const touch = (person: DirectoryEntry) => ({
    onTouchStart: (event: React.TouchEvent<HTMLElement>) => {
      const t = event.touches[0]!;
      const target = event.currentTarget;
      press.current = window.setTimeout(
        () => openMenu(person, t.clientX, t.clientY, target.querySelector<HTMLElement>(".person-more")),
        LONG_PRESS_MS,
      );
    },
    onTouchEnd: () => window.clearTimeout(press.current),
    onTouchMove: () => window.clearTimeout(press.current),
  });

  // L'étoile répond à l'appui ; la liste relue la range ensuite devant, ou la remet à sa place.
  const [starring, setStarring] = useState<Record<string, boolean>>({});
  const starred = (person: DirectoryEntry) => starring[person.id] ?? person.favorite;
  const favorite = async (person: DirectoryEntry) => {
    const value = !starred(person);
    setStarring((old) => ({ ...old, [person.id]: value }));
    await run(
      () => api("/api/contacts/favoris", { body: { id: person.id, value } }),
      value ? "Ajoutée aux favoris." : "Retirée des favoris.",
    );
    setStarring(({ [person.id]: _done, ...rest }) => rest);
  };
  const star = (p: DirectoryEntry) => (
    <button
      type="button"
      className="star-toggle"
      aria-pressed={starred(p)}
      aria-label={`${starred(p) ? "Retirer des favoris" : "Mettre en favori"} : ${p.displayName}`}
      title={starred(p) ? "Retirer des favoris" : "Mettre en favori"}
      onClick={() => void favorite(p)}
    >
      <span aria-hidden="true">{starred(p) ? "★" : "☆"}</span>
    </button>
  );
  const nickname = (p: DirectoryEntry) => p.nickname && <span className="person-nickname"> « {p.nickname} »</span>;
  const starMany = () =>
    run(() => api("/api/contacts/favoris/plusieurs", { body: { ids, value: true } }), "Étoile mise : ces personnes passent devant.");

  const selectionBar = selected.size > 0 && (
    <div className="selection-bar" role="region" aria-label="Sélection">
      <p>
        <b>{selected.size}</b> sélectionnée{selected.size > 1 ? "s" : ""} parmi les {people.length} affichées
        {total > people.length ? ` (${total} résultats en tout : seules les personnes affichées peuvent être sélectionnées)` : ""}.
      </p>
      <div className="cluster">
        <button type="button" className="btn small" onClick={() => setSelected(new Set(people.map((p) => p.id)))}>
          Tout sélectionner ({people.length})
        </button>
        <button type="button" className="btn small" onClick={() => setBulk("mail")}>
          Préparer un mail collectif
        </button>
        <button type="button" className="btn small" onClick={() => setBulk("list")}>
          Ranger dans un groupe
        </button>
        <button type="button" className="btn small" disabled={busy} onClick={() => void starMany()}>
          Mettre une étoile
        </button>
        {ids.length === 2 && (
          <Link className="btn small" href={`/contacts/doublons?a=${ids[0]}&b=${ids[1]}#comparer`}>
            Fusionner ces deux fiches
          </Link>
        )}
        <a className="btn small" href={`${exportBase}&portee=selection&ids=${ids.join(",")}`}>
          Exporter la sélection
        </a>
        <button type="button" className="btn small" onClick={() => setSelected(new Set())}>
          Vider la sélection
        </button>
      </div>
    </div>
  );

  return (
    <>
      {selectionBar}
      {layout === "grid" ? (
        <ul className="person-grid" aria-label="Personnes">
          {people.map((p, index) => (
            <li
              key={p.id}
              id={`carte-${p.id}`}
              className="person-card"
              data-selected={selected.has(p.id) || undefined}
              onContextMenu={onContext(p)}
              onKeyDown={onKeys(p)}
              {...touch(p)}
            >
              <div className="person-card-head">
                <Avatar name={p.displayName} photo={p.photo} size={44} />
                <div className="person-card-id">
                  <Link href={href(p.id)} className="person-card-link">
                    {p.displayName}
                  </Link>
                  {p.nickname && <p className="tiny soft truncate">« {p.nickname} »</p>}
                  {(p.jobTitle || p.organization) && (
                    <p className="tiny soft truncate">{[p.jobTitle, p.organization].filter(Boolean).join(" · ")}</p>
                  )}
                </div>
                {star(p)}
                <input
                  type="checkbox"
                  className="person-check"
                  aria-label={`Sélectionner ${p.displayName}`}
                  checked={selected.has(p.id)}
                  onChange={() => undefined}
                  onClick={(e) => toggle(index, e)}
                />
                <button
                  type="button"
                  className="person-more"
                  aria-haspopup="menu"
                  aria-label={`Actions pour ${p.displayName}`}
                  onClick={(e) => {
                    const box = e.currentTarget.getBoundingClientRect();
                    openMenu(p, box.right - 220, box.bottom + 4, e.currentTarget);
                  }}
                >
                  …
                </button>
              </div>
              <CardBody person={p} fields={cardFields} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="table person-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr">Sélection</span>
                </th>
                <th scope="col">Nom</th>
                {columns.map((c) => (
                  <th scope="col" key={c}>
                    {COLUMN_LABELS[c]}
                  </th>
                ))}
                <th scope="col">
                  <span className="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((p, index) => (
                <tr
                  key={p.id}
                  id={`carte-${p.id}`}
                  data-selected={selected.has(p.id) || undefined}
                  onContextMenu={onContext(p)}
                  onKeyDown={onKeys(p)}
                  {...touch(p)}
                >
                  <td>
                    <input
                      type="checkbox"
                      className="person-check"
                      aria-label={`Sélectionner ${p.displayName}`}
                      checked={selected.has(p.id)}
                      onChange={() => undefined}
                      onClick={(e) => toggle(index, e)}
                    />
                  </td>
                  <td>
                    <Link href={href(p.id)}>{p.displayName}</Link>
                    {nickname(p)}
                  </td>
                  {columns.map((c) => (
                    <td key={c}>{cell(p, c)}</td>
                  ))}
                  <td>
                    <span className="cluster" style={{ flexWrap: "nowrap", gap: 6 }}>
                      {star(p)}
                      <button
                        type="button"
                        className="person-more"
                        aria-haspopup="menu"
                        aria-label={`Actions pour ${p.displayName}`}
                        onClick={(e) => {
                          const box = e.currentTarget.getBoundingClientRect();
                          openMenu(p, box.right - 220, box.bottom + 4, e.currentTarget);
                        }}
                      >
                        …
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Feedback error={error} notice={notice} />
      {menu && (
        <PersonMenu
          person={menu.person}
          x={menu.x}
          y={menu.y}
          href={href(menu.person.id)}
          exportHref={`${exportBase}&format=vcf&portee=selection&ids=${menu.person.id}`}
          onFavorite={() => void favorite(menu.person)}
          onAddToList={() => {
            setSelected(new Set([menu.person.id]));
            setBulk("list");
          }}
          onClose={() => {
            menu.opener?.focus();
            setMenu(null);
          }}
        />
      )}
      <Dialog open={bulk === "list"} onClose={() => setBulk(null)} title="Ranger dans un groupe" subtitle={`${selected.size} personne(s)`}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const listId = lists.length ? groupChoice : "";
            const name = String(data.get("nom") ?? "").trim();
            if (!listId && !name) return;
            // Un nom tapé crée le groupe avec ces personnes ; sinon elles rejoignent le groupe choisi.
            void run(
              () =>
                listId
                  ? api("/api/contacts/listes/membres", { body: { listId, personIds: ids } })
                  : api("/api/contacts/listes", { body: { name, kind: "manual", personIds: ids } }),
              listId ? "Rangées dans le groupe." : "Groupe créé.",
            ).then((ok) => {
              if (ok) {
                setBulk(null);
                router.refresh();
              }
            });
          }}
        >
          {lists.length > 0 && (
            <label className="field">
              <span>Groupe</span>
              <select className="select" name="liste" value={groupChoice} onChange={(e) => setGroupChoice(e.target.value)}>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
                <option value="">Nouveau groupe…</option>
              </select>
            </label>
          )}
          {(lists.length === 0 || groupChoice === "") && (
            <label className="field">
              <span>Nom du nouveau groupe</span>
              <input className="input" name="nom" maxLength={80} autoComplete="off" placeholder="Potes de l'unif" required />
            </label>
          )}
          <button type="submit" className="btn primary" disabled={busy}>
            Ranger
          </button>
        </form>
      </Dialog>
      <Dialog open={bulk === "mail"} onClose={() => setBulk(null)} title="Mail collectif" subtitle="Rien ne part sans toi">
        <CollectiveMail people={chosen} />
      </Dialog>
    </>
  );
}

function CardBody({ person: p, fields }: { person: DirectoryEntry; fields: CardField[] }) {
  // Une donnée absente ne laisse jamais de ligne vide.
  const lines = fields.flatMap((field) => {
    if (field === "tags" && p.tags.length)
      return [
        <div key="tags" className="cluster person-tags">
          {p.tags.slice(0, 2).map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
          {p.tags.length > 2 && <Tag>+{p.tags.length - 2}</Tag>}
        </div>,
      ];
    if (field === "contact" && p.primaryContact)
      return [
        <p key="contact" className="tiny truncate">
          <span className="sr">{p.primaryContact.kind === "mail" ? "Adresse mail : " : "Téléphone : "}</span>
          {p.primaryContact.value}
        </p>,
      ];
    if (field === "last_exchange" && p.lastExchangeAt)
      return [
        <p key="exchange" className="tiny muted">
          Dernier échange {dateFmt.format(p.lastExchangeAt)}
        </p>,
      ];
    if (field === "city" && p.city)
      return [
        <p key="city" className="tiny muted">
          {p.city}
        </p>,
      ];
    if (field === "project" && p.projects.length)
      return [
        <div key="project" className="cluster">
          {p.projects.slice(0, 2).map((x) => (
            <Tag key={x.id} kind="project" color={x.color}>
              {x.label}
            </Tag>
          ))}
          {p.projects.length > 2 && <Tag>+{p.projects.length - 2}</Tag>}
        </div>,
      ];
    if (field === "birthday" && p.nextBirthday)
      return [
        <p key="birthday" className="tiny muted">
          Anniversaire {p.nextBirthday.inDays === 0 ? "aujourd'hui" : formatDay(p.nextBirthday.date)}
        </p>,
      ];
    return [];
  });
  return lines.length ? <div className="person-card-body">{lines}</div> : null;
}

function cell(p: DirectoryEntry, column: ListColumn) {
  if (column === "organization") return p.organization ?? "";
  if (column === "project")
    return p.projects.length ? (
      <span className="cluster">
        {p.projects.map((x) => (
          <Tag key={x.id} kind="project" color={x.color}>
            {x.label}
          </Tag>
        ))}
      </span>
    ) : (
      ""
    );
  if (column === "relation") return p.relation ?? "";
  if (column === "city") return p.city ?? "";
  if (column === "last_exchange") return p.lastExchangeAt ? formatAgo(p.lastExchangeAt) : "";
  return p.nextMeetingAt ? dayTime.format(p.nextMeetingAt) : "";
}

function PersonMenu({
  person,
  x,
  y,
  href,
  exportHref,
  onFavorite,
  onAddToList,
  onClose,
}: {
  person: DirectoryEntry;
  x: number;
  y: number;
  href: string;
  exportHref: string;
  onFavorite: () => void;
  onAddToList: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const away = (event: globalThis.MouseEvent) => {
      if (!element?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onClose]);
  const phone = person.phones[0]?.value;
  const email = person.emails[0]?.value;
  const items: { label: string; href?: string; download?: boolean; act?: () => void }[] = [
    { label: "Ouvrir la fiche", href },
    { label: "Modifier", href: `/contacts/${person.id}?onglet=details#modifier` },
    ...(phone ? [{ label: `Appeler (${phone})`, href: `tel:${phone.replace(/[^\d+]/g, "")}` }] : []),
    ...(email ? [{ label: "Envoyer un mail", href: `mailto:${email}` }] : []),
    { label: "Envoyer un message", href: `/messages?contact=${person.id}` },
    { label: "Programmer un rendez-vous", href: `/contacts/${person.id}?onglet=agenda` },
    { label: person.favorite ? "Retirer des favoris" : "Ajouter aux favoris", act: onFavorite },
    { label: "Ajouter à une liste…", act: onAddToList },
    { label: "Fusionner un doublon", href: "/contacts/doublons" },
    { label: "Exporter la fiche", href: exportHref },
  ];
  const left = Math.max(8, Math.min(x, (typeof window === "undefined" ? 1024 : window.innerWidth) - 240));
  const top = Math.max(8, Math.min(y, (typeof window === "undefined" ? 768 : window.innerHeight) - items.length * 44 - 16));
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const entries = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      entries[(at + (event.key === "ArrowDown" ? 1 : entries.length - 1)) % entries.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      entries[event.key === "Home" ? 0 : entries.length - 1]?.focus();
    }
  };
  return (
    <div
      ref={ref}
      className="context-menu enter-menu"
      role="menu"
      aria-label={`Actions pour ${person.displayName}`}
      style={{ left, top }}
      onKeyDown={move}
    >
      {items.map((item) =>
        item.href ? (
          <a key={item.label} role="menuitem" tabIndex={-1} href={item.href} download={item.download || undefined} onClick={onClose}>
            {item.label}
          </a>
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              item.act?.();
              onClose();
            }}
          >
            {item.label}
          </button>
        ),
      )}
    </div>
  );
}

/**
 * Mail collectif : destinataires dédoublonnés, personnes sans adresse signalées, copie cachée proposée pour
 * protéger les adresses. Rien ne part d'ici : le lien ouvre l'application de mail, où Alex relit et envoie.
 */
function CollectiveMail({ people }: { people: DirectoryEntry[] }) {
  const [hidden, setHidden] = useState(true);
  const addresses = [...new Set(people.flatMap((p) => (p.emails[0] ? [p.emails[0].value.toLowerCase()] : [])))];
  const missing = people.filter((p) => !p.emails.length);
  const href = addresses.length ? (hidden ? `mailto:?bcc=${addresses.join(",")}` : `mailto:${addresses.join(",")}`) : null;
  return (
    <div className="stack">
      <p>
        <b>{addresses.length}</b> destinataire{addresses.length > 1 ? "s" : ""} (adresses en double retirées).
      </p>
      {missing.length > 0 && <p className="tiny warn">Sans adresse mail : {missing.map((p) => p.displayName).join(", ")}.</p>}
      <ul className="tiny soft">
        {addresses.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
      <label className="cluster">
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Mettre les destinataires en copie cachée
        (Cci), pour que personne ne voie les adresses des autres
      </label>
      {href ? (
        <a className="btn primary" href={href}>
          Ouvrir dans l&apos;application de mail
        </a>
      ) : (
        <p className="soft">Aucune adresse mail dans cette sélection.</p>
      )}
    </div>
  );
}
