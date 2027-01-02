import Link from "@/components/link";
import { formatDateTime } from "@/components/format";
import { Empty } from "@/components/hud";
import { DuplicateDecision, MergeForm, UndoMergeButton, type ConflictRow, type PreviewRow } from "@/components/crm/duplicates";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate } from "@/lib/time";
import {
  conflictingFields,
  CUSTOM_FIELDS,
  FIELD_LABELS,
  mergeFields,
  TEXT_FIELDS,
  type DuplicateHint,
  type MergeableFields,
} from "@/domains/crm/dedupe";
import { formatAddress } from "@/domains/crm/geography";
import { formatBirthday } from "@/domains/crm/format";
import { duplicatePair, listDuplicateCandidates, listMerges } from "@/domains/crm/merge";
import { getPerson, type Person } from "@/domains/crm/people";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Doublons" };

/**
 * Plan unique 35 : les fiches qui désignent peut-être la même personne. Rien n'est fusionné d'office :
 * chaque paire montre ses indices, un comparatif champ par champ, et trois choix — fusionner, ignorer,
 * reporter. Les fusions récentes s'annulent d'ici.
 */

function hintLabel(h: DuplicateHint): string {
  switch (h.kind) {
    case "email":
      return `Même adresse : ${h.value}`;
    case "phone":
      return `Même numéro : ${h.value}`;
    case "name":
      return `Noms proches (${Math.round(h.score * 100)} %)`;
    case "shared_phone":
      return `Numéro partagé ${h.value} : peut-être deux personnes d'un même foyer`;
    case "birthday_same":
      return "Même anniversaire";
    case "birthday_differs":
      return "Anniversaires différents";
  }
}

const fieldsOf = (p: Person): MergeableFields => ({
  givenName: p.givenName,
  familyName: p.familyName,
  organization: p.organization,
  jobTitle: p.jobTitle,
  emails: p.emails,
  phones: p.phones,
  addresses: p.addresses,
  birthday: p.birthday,
  notes: p.notes,
  tags: p.tags,
  important: p.important,
  keepInTouchDays: p.keepInTouchDays,
  giftIdeas: p.giftIdeas,
  customFields: p.customFields,
  linkedinUrl: p.linkedinUrl,
  contextId: p.contextId,
});

export default async function DuplicatesPage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  await requireOwnerPage();
  const query = await searchParams;
  const pool = getPool();
  const [candidates, merges, contexts] = await Promise.all([
    listDuplicateCandidates(pool, localDate()),
    listMerges(pool, undefined, 10),
    listContexts(pool),
  ]);
  const selected = query.a && query.b ? await Promise.all([getPerson(pool, query.a), getPerson(pool, query.b)]) : null;
  const pair = selected?.[0] && selected[1] ? await duplicatePair(pool, selected[0].id, selected[1].id) : null;
  const contextLabel = (id: string | null) => (id ? (contexts.find((c) => c.id === id)?.label ?? id) : null);

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / doublons
        </p>
        <h1 className="page-title">Doublons possibles</h1>
        <p className="page-intro">Rien n&apos;est fusionné sans toi. Compare, puis fusionne, ignore ou reporte.</p>
      </div>

      {selected && (!selected[0] || !selected[1]) && (
        <p className="alert" role="status">
          L&apos;une des deux fiches n&apos;existe plus (déjà fusionnée ou supprimée).
        </p>
      )}

      {selected?.[0] && selected[1] && pair && <Compare a={selected[0]} b={selected[1]} hints={pair.hints} contextLabel={contextLabel} />}

      <section className="panel" aria-labelledby="doublons-liste">
        <h2 id="doublons-liste" className="lbl">
          <span>À examiner</span>
          <b>{candidates.length}</b>
        </h2>
        {candidates.length === 0 ? (
          <Empty>Aucun doublon possible : chaque fiche a ses propres adresses, numéros et nom.</Empty>
        ) : (
          <ul className="list dup-list">
            {candidates.map((c) => {
              const [a, b] = c.people;
              const label = `${a.displayName} et ${b.displayName}`;
              return (
                <li key={`${c.a}|${c.b}`} className="dup-item">
                  <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                    <strong>
                      <Link href={`/contacts/${a.id}`}>{a.displayName}</Link> · <Link href={`/contacts/${b.id}`}>{b.displayName}</Link>
                    </strong>
                    <span className="pw-state" data-tone={c.strength === "strong" ? "late" : undefined}>
                      {c.strength === "strong" ? "Probable" : "À vérifier"}
                    </span>
                  </div>
                  <ul className="dup-hints" aria-label={`Indices : ${label}`}>
                    {c.hints.map((h, i) => (
                      <li key={i} className="chip" data-kind={h.kind}>
                        {hintLabel(h)}
                      </li>
                    ))}
                  </ul>
                  <div className="cluster">
                    <Link className="btn small" href={`/contacts/doublons?a=${a.id}&b=${b.id}#comparer`}>
                      Comparer et fusionner<span className="sr"> : {label}</span>
                    </Link>
                    <DuplicateDecision a={a.id} b={b.id} label={label} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="panel" aria-labelledby="fusions-recentes">
        <h2 id="fusions-recentes" className="lbl">
          <span>Fusions récentes</span>
        </h2>
        {merges.length === 0 ? (
          <Empty>Aucune fusion pour l&apos;instant.</Empty>
        ) : (
          <ul className="list dup-merges" style={{ gap: 8 }}>
            {merges.map((m) => (
              <li key={m.id} className="row" style={{ flexWrap: "wrap" }}>
                <span>
                  « {m.mergedName} » fusionnée dans <Link href={`/contacts/${m.keptId}`}>{m.keptName}</Link>
                  <span className="mono tiny muted"> · {formatDateTime(m.createdAt)}</span>
                  {m.remoteDelete && <span className="tiny muted"> · supprimée d&apos;iCloud</span>}
                </span>
                {m.undoneAt ? <span className="tiny muted">annulée</span> : <UndoMergeButton id={m.id} label={m.mergedName} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Compare({
  a,
  b,
  hints,
  contextLabel,
}: {
  a: Person;
  b: Person;
  hints: DuplicateHint[];
  contextLabel: (id: string | null) => string | null;
}) {
  const fa = fieldsOf(a);
  const fb = fieldsOf(b);
  const show = (p: MergeableFields, f: string): string => {
    switch (f) {
      case "emails":
        return p.emails.map((e) => e.value).join("\n");
      case "phones":
        return p.phones.map((t) => t.value).join("\n");
      case "addresses":
        return (p.addresses ?? []).map(formatAddress).filter(Boolean).join("\n");
      case "birthday":
        return p.birthday ? formatBirthday(p.birthday) : "";
      case "tags":
        return p.tags.join(", ");
      case "contextId":
        return contextLabel(p.contextId) ?? "";
      case "customFields":
        return p.customFields.map((c) => `${c.label} : ${c.value}`).join(" · ");
      case "important":
        return p.important ? "oui" : "";
      case "keepInTouchDays":
        return p.keepInTouchDays ? `tous les ${p.keepInTouchDays} jours` : "";
      default:
        return String((p as unknown as Record<string, unknown>)[f] ?? "");
    }
  };
  // La réunion des deux fiches, pour les listes : adresses, numéros, étiquettes.
  const union = mergeFields(fa, fb);
  const rows: PreviewRow[] = Object.keys(FIELD_LABELS).map((f) => ({
    field: f,
    label: FIELD_LABELS[f as keyof typeof FIELD_LABELS],
    a: show(fa, f),
    b: show(fb, f),
    both: show(union, f),
  }));
  const conflicts: ConflictRow[] = conflictingFields(fa, fb).map((f) => ({
    field: f,
    label: FIELD_LABELS[f],
    a: show(fa, f),
    b: show(fb, f),
    text: (TEXT_FIELDS as readonly string[]).includes(f),
    custom: (CUSTOM_FIELDS as readonly string[]).includes(f),
  }));
  const icloudA = a.source === "icloud";
  const icloudB = b.source === "icloud";
  // Par défaut on garde la fiche d'iCloud (l'iPhone la connaît), sinon la plus ancienne.
  const defaultKeep = icloudA !== icloudB ? (icloudA ? a.id : b.id) : a.createdAt <= b.createdAt ? a.id : b.id;
  return (
    <section className="panel stack" aria-labelledby="comparer-titre" id="comparer">
      <h2 id="comparer-titre" className="lbl">
        <span>
          Comparer « {a.displayName} » et « {b.displayName} »
        </span>
      </h2>
      {hints.length > 0 && (
        <ul className="dup-hints" aria-label="Indices">
          {hints.map((h, i) => (
            <li key={i} className="chip" data-kind={h.kind}>
              {hintLabel(h)}
            </li>
          ))}
        </ul>
      )}
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Comparatif champ par champ">
        <table className="table dup-table">
          <thead>
            <tr>
              <th scope="col">Champ</th>
              <th scope="col">Fiche A : {a.displayName}</th>
              <th scope="col">Fiche B : {b.displayName}</th>
              <th scope="col">Comparaison</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Source</th>
              <td>{icloudA ? `iCloud${a.addressBookName ? ` · ${a.addressBookName}` : ""}` : "SYLAS seulement"}</td>
              <td>{icloudB ? `iCloud${b.addressBookName ? ` · ${b.addressBookName}` : ""}` : "SYLAS seulement"}</td>
              <td />
            </tr>
            {rows
              .filter((r) => r.a || r.b)
              .map((r) => (
                <tr key={r.field} data-state={r.a === r.b ? "same" : !r.a || !r.b ? "one" : "differs"}>
                  <th scope="row">{r.label}</th>
                  <td style={{ whiteSpace: "pre-wrap" }}>{r.a || "—"}</td>
                  <td style={{ whiteSpace: "pre-wrap" }}>{r.b || "—"}</td>
                  <td className="tiny">{r.a === r.b ? "identique" : !r.a || !r.b ? "d'un seul côté : gardé" : "différent"}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p className="tiny muted">
        Les échanges, relations, tâches, prêts, messages, détails (surnom compris), groupes et photo de la fiche en double passent sur la
        fiche gardée. La fiche en double est archivée avec sa vCard et ses notes : la fusion s&apos;annule.
      </p>
      <MergeForm
        a={{ id: a.id, name: a.displayName, icloud: icloudA, deletable: icloudA && a.editable }}
        b={{ id: b.id, name: b.displayName, icloud: icloudB, deletable: icloudB && b.editable }}
        rows={rows}
        conflicts={conflicts}
        defaultKeep={defaultKeep}
      />
      <DuplicateDecision a={a.id} b={b.id} label={`${a.displayName} et ${b.displayName}`} />
    </section>
  );
}
