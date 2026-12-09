"use client";

/**
 * « C'est ce livre-ci ? » (scan d'un livre) : un livre de même titre est déjà
 * dans la bibliothèque sans ISBN — souvent importé de Notion. Oui : l'ISBN
 * complète sa fiche. Non : un nouveau livre est créé.
 */
export type SameBookQuestion = {
  isbn13: string;
  lookup: { title: string; authors: string[] };
  candidates: { id: string; title: string; authors: string[] }[];
};

export function SameBook({
  question,
  busy,
  onAnswer,
}: {
  question: SameBookQuestion;
  busy: boolean;
  onAnswer: (answer: { attachTo: string } | { newBook: true }) => void;
}) {
  const scanned = `« ${question.lookup.title} »${question.lookup.authors.length ? `, ${question.lookup.authors.join(", ")}` : ""}`;
  return (
    <section className="panel stack same-book" aria-label="C'est ce livre-ci ?" style={{ gap: 8 }}>
      <p style={{ margin: 0 }}>
        Tu as scanné {scanned}. {question.candidates.length > 1 ? "Ces livres sont" : "Ce livre est"} déjà là, sans ISBN : est-ce le même ?
      </p>
      <ul className="list" style={{ gap: 6 }}>
        {question.candidates.map((c) => (
          <li key={c.id}>
            <button type="button" className="btn small" disabled={busy} onClick={() => onAnswer({ attachTo: c.id })}>
              Oui, c&apos;est « {c.title} »{c.authors.length ? ` (${c.authors.join(", ")})` : ""}
            </button>
          </li>
        ))}
      </ul>
      <div>
        <button type="button" className="btn small" disabled={busy} onClick={() => onAnswer({ newBook: true })}>
          Non, c&apos;est un autre livre
        </button>
      </div>
    </section>
  );
}
