"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { NetworkCircle, NetworkNode } from "@/domains/crm/network";
import { api } from "../use-api";
import { NodePicker, type PickedNode } from "./node-picker";
import styles from "./network.module.css";

/**
 * Communication V7, étape 16E (C10) : les groupes d'Alex dans « Mon réseau ». Un groupe est une liste manuelle de
 * l'annuaire montrée sur la carte : les mêmes membres des deux côtés. Y entrer ou en sortir ne change ni une
 * proximité, ni un lien, ni une étiquette, et ne relie pas les membres entre eux.
 */

export type Outcome = { text: string; undo?: () => Promise<unknown> };
const people = (n: number) => `${n} personne${n > 1 ? "s" : ""}`;

/** Ajouter une personne à un groupe, ou l'en retirer ; rend de quoi annuler. */
export async function changeMember(
  circle: { listId: string; name: string },
  person: { id: string; label: string },
  add: boolean,
): Promise<Outcome> {
  const send = (remove: boolean) =>
    api<{ changed: number }>("/api/contacts/listes/membres", { body: { listId: circle.listId, personIds: [person.id], remove } });
  const { changed } = await send(!add);
  // Rien n'a changé (déjà fait dans un autre onglet) : « Annuler » déferait le geste d'avant.
  if (!changed) return { text: `${person.label} ${add ? "est déjà" : "n'est plus"} dans « ${circle.name} ».` };
  return {
    text: add ? `${person.label} est dans « ${circle.name} ».` : `${person.label} n'est plus dans « ${circle.name} ». Sa fiche reste.`,
    undo: () => send(add),
  };
}

/** Dans la fenêtre d'une bulle : ses groupes à cocher, et celui qui décide de sa zone. */
export function NodeCircles({
  node,
  circles,
  groupLabel,
  onMember,
  onMain,
}: {
  node: NetworkNode;
  circles: NetworkCircle[];
  groupLabel: (key: string) => string;
  onMember: (circle: NetworkCircle, add: boolean) => void;
  onMain: (group: string | null) => void;
}) {
  if (!circles.length && node.groups.length < 2) return null;
  return (
    <details>
      <summary className="tiny">Ses groupes</summary>
      <div className="stack" style={{ gap: 6 }}>
        {circles.map((c) => (
          <label key={c.key} className="toggle tiny">
            <input type="checkbox" checked={node.groups.includes(c.key)} onChange={(e) => onMember(c, e.target.checked)} />
            {c.name}
          </label>
        ))}
        {node.groups.length > 1 && (
          <label className="field tiny">
            <span>Groupe principal</span>
            <select className="select" value={node.mainGroup ?? ""} onChange={(e) => onMain(e.target.value || null)}>
              <option value="">Automatique{node.mainGroup ? "" : ` (${groupLabel(node.groups[0]!)})`}</option>
              {node.groups.map((g) => (
                <option key={g} value={g}>
                  {groupLabel(g)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </details>
  );
}

/** Créer, remplir, renommer et retirer ses groupes. */
export function NetworkCircles({
  circles,
  otherLists,
}: {
  circles: NetworkCircle[];
  otherLists: { id: string; name: string; count: number }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Outcome | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const run = async (work: () => Promise<Outcome>) => {
    setBusy(true);
    setError("");
    setNotice(null);
    try {
      setNotice(await work());
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const show = (list: { id: string; name: string }, onNetwork: boolean) =>
    run(async () => {
      const send = (value: boolean) => api(`/api/contacts/listes/${list.id}`, { method: "PATCH", body: { onNetwork: value } });
      await send(onNetwork);
      return {
        text: onNetwork
          ? `« ${list.name} » est sur la carte.`
          : `« ${list.name} » n'est plus sur la carte. La liste reste dans l'annuaire.`,
        undo: () => send(!onNetwork),
      };
    });

  return (
    <div className="stack">
      <p className="tiny soft">
        Un groupe rassemble les personnes de ton choix. C&apos;est aussi une liste de ton annuaire : les mêmes membres des deux côtés. Il ne
        change ni leur proximité, ni leurs liens.
      </p>
      <form
        className={`cluster ${styles.filters}`}
        aria-label="Nouveau groupe"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = String(new FormData(form).get("nom") ?? "").trim();
          void run(async () => {
            const { id } = await api<{ id: string }>("/api/contacts/listes", { body: { name, kind: "manual", onNetwork: true } });
            setOpen(id);
            return { text: `« ${name} » est créé : ajoute ses membres.` };
          }).then((ok) => ok && form.reset());
        }}
      >
        <label className="field">
          <span>Nom du nouveau groupe</span>
          <input className="input" name="nom" required maxLength={80} autoComplete="off" placeholder="Anciens du camp" />
        </label>
        <button type="submit" className="btn primary" disabled={busy}>
          Créer le groupe
        </button>
      </form>

      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
      <p role="status" className="tiny">
        {notice?.text}{" "}
        {notice?.undo && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(async () => (await notice.undo!(), { text: "Annulé." }))}
          >
            Annuler
          </button>
        )}
      </p>

      {circles.length > 0 && (
        <ul className={styles.circles} aria-label="Tes groupes">
          {circles.map((c) => (
            <li key={c.key}>
              <button
                type="button"
                className={styles.circleHead}
                aria-expanded={open === c.listId}
                onClick={() => setOpen(open === c.listId ? null : c.listId)}
              >
                <strong>{c.name}</strong>
                <span className="tiny muted">
                  {people(c.members.length)}
                  {c.members.some((m) => !m.shown) && `, dont ${c.members.filter((m) => m.shown).length} sur la carte`}
                </span>
              </button>
              {open === c.listId && (
                <CircleEditor
                  key={c.name}
                  circle={c}
                  busy={busy}
                  onMember={(person, add) => run(() => changeMember(c, person, add))}
                  onRename={(name) =>
                    run(async () => {
                      const send = (value: string) => api(`/api/contacts/listes/${c.listId}`, { method: "PATCH", body: { name: value } });
                      await send(name);
                      return { text: `« ${c.name} » s'appelle maintenant « ${name} ».`, undo: () => send(c.name) };
                    })
                  }
                  onHide={() => show({ id: c.listId, name: c.name }, false)}
                  onDelete={() =>
                    run(async () => {
                      await api(`/api/contacts/listes/${c.listId}`, { method: "DELETE" });
                      return { text: `« ${c.name} » est supprimé. Aucune fiche n'a changé.` };
                    })
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {otherLists.length > 0 && (
        <form
          className={`cluster ${styles.filters}`}
          aria-label="Montrer une liste de l'annuaire"
          onSubmit={(e) => {
            e.preventDefault();
            const id = String(new FormData(e.currentTarget).get("liste") ?? "");
            const list = otherLists.find((l) => l.id === id);
            if (list) void show(list, true);
          }}
        >
          <label className="field">
            <span>Une liste que tu as déjà</span>
            <select className="select" name="liste">
              {otherLists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({people(l.count)})
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Montrer sur la carte
          </button>
        </form>
      )}
    </div>
  );
}

function CircleEditor({
  circle,
  busy,
  onMember,
  onRename,
  onHide,
  onDelete,
}: {
  circle: NetworkCircle;
  busy: boolean;
  onMember: (person: { id: string; label: string }, add: boolean) => Promise<boolean>;
  onRename: (name: string) => Promise<boolean>;
  onHide: () => void;
  onDelete: () => void;
}) {
  const [person, setPerson] = useState<PickedNode | null>(null);
  const [round, setRound] = useState(0);
  const [name, setName] = useState(circle.name);
  const [deleting, setDeleting] = useState(false);
  const wanted = name.trim();
  return (
    <div className={`stack ${styles.circleBody}`}>
      <form
        className={`cluster ${styles.filters}`}
        aria-label={`Ajouter à ${circle.name}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (!person) return;
          void onMember(person, true).then((ok) => {
            if (!ok) return;
            setPerson(null);
            setRound((r) => r + 1);
          });
        }}
      >
        <div className={styles.grow}>
          <NodePicker
            key={round}
            label="Ajouter une personne"
            value={person}
            onChange={setPerson}
            organizations={false}
            mentions={false}
            exclude="moi"
          />
        </div>
        <button type="submit" className="btn primary" disabled={busy || !person}>
          Ajouter
        </button>
      </form>
      {circle.members.length === 0 ? (
        <p className="tiny muted">Personne pour l&apos;instant : la zone apparaît sur la carte avec son premier membre.</p>
      ) : (
        <ul className="list" aria-label={`Membres de ${circle.name}`}>
          {circle.members.map((m) => (
            <li key={m.id} className="row">
              <span>
                <Link href={`/contacts/${m.id}?fiche=relationnelle`}>{m.label}</Link>
                {!m.shown && <span className="tiny muted"> · pas sur la carte (éloignée ou à préciser)</span>}
              </span>
              <button type="button" className="btn small" disabled={busy} onClick={() => void onMember(m, false)}>
                Retirer<span className="sr"> {m.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className={`cluster ${styles.filters}`}
        aria-label={`Renommer ${circle.name}`}
        onSubmit={(e) => {
          e.preventDefault();
          void onRename(wanted);
        }}
      >
        <label className="field">
          <span>Nom du groupe</span>
          <input className="input" value={name} required maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="submit" className="btn" disabled={busy || !wanted || wanted === circle.name}>
          Renommer
        </button>
      </form>
      {deleting ? (
        <div className="cluster" role="group" aria-label={`Supprimer ${circle.name}`}>
          <span className="tiny">Supprimer « {circle.name} » de la carte et de l&apos;annuaire ? Les fiches restent.</span>
          <button type="button" className="btn" disabled={busy} onClick={onDelete}>
            Oui, supprimer
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => setDeleting(false)}>
            Garder
          </button>
        </div>
      ) : (
        <div className="cluster">
          <button type="button" className="btn" disabled={busy} onClick={onHide}>
            Retirer de la carte
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => setDeleting(true)}>
            Supprimer
          </button>
        </div>
      )}
    </div>
  );
}
