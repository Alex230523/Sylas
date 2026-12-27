"use client";

import Link from "@/components/link";
import type { FileGroup, FileRef, FileSearch } from "@/domains/search/files";
import { FILE_KINDS } from "@/domains/search/file-kinds";
import { AttachmentImport } from "../documents/attachment-import";
import { MediaPiece, sizeLabel } from "../messages/media-piece";
import styles from "./file-results.module.css";

/**
 * Les fichiers trouvés (V7 12B) : un fichier une seule fois, avec tous les endroits où il est. Une pièce d'un message se
 * demande au Mac d'ici ; une pièce d'un mail ou d'un message se range dans Documents, toujours sur un clic.
 */
const when = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Brussels" });
const ONE = { pdf: "PDF", image: "Image", video: "Vidéo", audio: "Vocal", document: "Fichier" } as const;
const PLACE: Record<string, string> = { mails: "Mail", documents: "Document" };

function Place({ r, paperlessConnected }: { r: FileRef; paperlessConnected: boolean }) {
  const at = when.format(new Date(r.at));
  return (
    <li className={styles.ref}>
      <p className={styles.line}>
        <span className={styles.place}>{PLACE[r.place] ?? r.place}</span>
        <Link href={r.href}>{r.about ?? "Ouvrir"}</Link>
        <span className="tiny soft">{[r.from, at, r.project].filter(Boolean).join(" · ")}</span>
      </p>
      {r.mail?.importable && (
        <AttachmentImport
          mailItemId={r.mail.itemId}
          attachmentId={r.mail.attachmentId}
          filename={r.name ?? "la pièce jointe"}
          state={r.mail.state}
          paperlessConnected={paperlessConnected}
        />
      )}
      {r.message && (
        <MediaPiece
          entryId={r.message.entryId}
          index={r.message.index}
          media={r.message.media}
          file={r.message.file}
          platform={r.place}
          about={`de ${r.from ?? r.about ?? "quelqu'un"}, ${at}`}
          available={r.place !== "Slack"}
        />
      )}
    </li>
  );
}

function File({ group, paperlessConnected }: { group: FileGroup; paperlessConnected: boolean }) {
  const first = group.refs[0]!;
  const filed = group.refs.some((r) => r.place === "documents") && group.refs.length > 1;
  return (
    <li className={styles.file}>
      <h3 className={styles.name}>{first.name ?? `${ONE[first.kind]} sans nom`}</h3>
      <p className="tiny soft">
        {[
          first.name ? FILE_KINDS[first.kind] : null,
          sizeLabel(first.size ?? undefined),
          group.refs.length > 1 ? `à ${group.refs.length} endroits (même nom, même taille)` : null,
          filed ? "déjà dans Documents" : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <ul className={styles.refs}>
        {group.refs.map((r) => (
          <Place key={r.key} r={r} paperlessConnected={paperlessConnected} />
        ))}
      </ul>
    </li>
  );
}

export function FileResults({
  result,
  filtered,
  paperlessConnected,
}: {
  result: FileSearch;
  filtered: boolean;
  paperlessConnected: boolean;
}) {
  const { groups, total, notes } = result;
  return (
    <section className="panel" aria-labelledby="fichiers-trouves">
      <h2 id="fichiers-trouves" className="lbl">
        <span>{filtered ? "Fichiers trouvés" : "Fichiers récents"}</span>
        <span>{total}</span>
      </h2>
      {groups.length === 0 && (
        <p className="empty">{notes.length ? "Rien trouvé dans ce qui a pu être lu." : "Aucun fichier ne correspond."}</p>
      )}
      <ul className={styles.files}>
        {groups.map((g) => (
          <File key={g.key} group={g} paperlessConnected={paperlessConnected} />
        ))}
      </ul>
      {total > groups.length && (
        <p className="tiny" role="note">
          Les {groups.length} plus récents sur {total}. Ajoute un filtre pour voir les autres.
        </p>
      )}
      {notes.map((n) => (
        <p key={n} className="tiny" role="note">
          {n}
        </p>
      ))}
      <p className="tiny soft">
        Jamais cherchés : les papiers d&apos;identité et de santé, les conversations privées ou exclues, les indésirables et la corbeille.
        Le contenu des pièces jointes n&apos;est pas lu.
      </p>
    </section>
  );
}
