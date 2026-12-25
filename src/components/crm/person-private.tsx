"use client";

import { useEffect, useState } from "react";
import { formatIban, qrUnavailable, transferQrText, type BankDetails } from "@/domains/crm/bank-format";
import { qrMatrix, qrPath } from "@/lib/qr";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { formatDayYear } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { PersonOperations } from "./person-operations";
import styles from "./person-details.module.css";

type Note = { id: string; text: string; updatedAt: string };
type Bank = { id: string; holder: string; bank: string | null; masked: string; currency: string };
type Content = { notes: Note[]; banks: Bank[] };
const PATH = "/api/contacts/prive";
/** Un IBAN affiché se remasque seul. */
const VISIBLE_MS = 60_000;
const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });

/** QR de virement : ce qui partira est montré d'abord, puis le code est dessiné ici, sans aucun service. */
function TransferQr({ bank }: { bank: BankDetails }) {
  const [draft, setDraft] = useState<{ cents: number | null; message: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const matrix = draft && ready ? qrMatrix(transferQrText(bank, draft)) : null;
  const drawing = matrix ? qrPath(matrix) : null;
  if (!draft)
    return (
      <form
        className="stack"
        onSubmit={submitHandler((data) => {
          const text = String(data.get("amount") ?? "")
            .replace(/\s/g, "")
            .replace(",", ".");
          const cents = text ? Math.round(Number(text) * 100) : null;
          if (cents !== null && !(cents >= 1 && cents <= 99_999_999_999)) return setError("Montant invalide.");
          setError("");
          setDraft({ cents, message: String(data.get("message") ?? "") });
        })}
      >
        <label className="field">
          <span>Montant en euros (facultatif)</span>
          <input className="input" name="amount" inputMode="decimal" maxLength={15} autoComplete="off" />
        </label>
        <label className="field">
          <span>Communication (facultatif)</span>
          <input className="input" name="message" maxLength={140} autoComplete="off" />
        </label>
        <Feedback error={error} notice="" />
        <div>
          <button type="submit" className="btn">
            Vérifier
          </button>
        </div>
      </form>
    );
  return (
    <div className="stack">
      <ul className={styles.rows} aria-label="À vérifier">
        {[
          ["Destinataire", bank.holder],
          ["Compte", formatIban(bank.iban)],
          ["Montant", draft.cents ? EUR.format(draft.cents / 100) : "à saisir dans l'application de la banque (EUR)"],
          ["Communication", draft.message || "aucune"],
        ].map(([label, value]) => (
          <li key={label} className={styles.row}>
            <span className={styles.text}>
              <span className={styles.label}>{label}</span>
              {value}
            </span>
          </li>
        ))}
      </ul>
      {drawing && (
        <div className={styles.qr}>
          <svg
            className="qr"
            viewBox={`0 0 ${drawing.size} ${drawing.size}`}
            role="img"
            aria-label={`QR de virement vers ${bank.holder}`}
            shapeRendering="crispEdges"
          >
            <rect width={drawing.size} height={drawing.size} fill="#fff" />
            <path d={drawing.d} fill="#000" />
          </svg>
          <p className="tiny muted">À scanner avec l&apos;application de ta banque. SYLAS ne paie rien.</p>
        </div>
      )}
      <div className="cluster">
        {!ready && (
          <button type="button" className="btn primary" onClick={() => setReady(true)}>
            Dessiner le QR
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            setReady(false);
            setDraft(null);
          }}
        >
          Changer
        </button>
      </div>
    </div>
  );
}

function BankForm({
  personId,
  name,
  edit,
  onDone,
}: {
  personId: string;
  name: string;
  edit?: BankDetails & { id: string };
  onDone: () => void;
}) {
  const { busy, error, errorCode, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const text = (key: string) => String(data.get(key) ?? "");
        const ok = await run(
          () =>
            api(`${PATH}/comptes`, {
              body: {
                personId,
                id: edit?.id ?? null,
                holder: text("holder"),
                bank: text("bank"),
                iban: text("iban"),
                bic: text("bic"),
                currency: text("currency"),
              },
            }),
          "",
          { refresh: false },
        );
        if (ok) onDone();
      })}
    >
      <label className="field">
        <span>Titulaire</span>
        <input className="input" name="holder" required maxLength={70} defaultValue={edit?.holder ?? name} autoComplete="off" />
      </label>
      <label className="field">
        <span>IBAN</span>
        <input
          className="input"
          name="iban"
          required
          maxLength={60}
          defaultValue={edit ? formatIban(edit.iban) : ""}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
      </label>
      <div className="form-grid">
        <label className="field">
          <span>Banque (facultatif)</span>
          <input className="input" name="bank" maxLength={80} defaultValue={edit?.bank ?? ""} autoComplete="off" />
        </label>
        <label className="field">
          <span>BIC (facultatif)</span>
          <input className="input" name="bic" maxLength={20} defaultValue={edit?.bic ?? ""} autoComplete="off" spellCheck={false} />
        </label>
        <label className="field">
          <span>Devise</span>
          <input className="input" name="currency" required minLength={3} maxLength={3} defaultValue={edit?.currency ?? "EUR"} />
        </label>
      </div>
      <Feedback error={error} code={errorCode} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

/**
 * La rubrique privée d'une fiche : rien n'est dans la page tant qu'elle est repliée. Un IBAN reste masqué, s'affiche ou se
 * copie sur un geste, puis se remasque : après une minute, en repliant, en changeant d'onglet ou en quittant la fiche.
 */
export function PersonPrivate({ personId, name, financesOn }: { personId: string; name: string; financesOn: boolean }) {
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState<Content | null>(null);
  const [shown, setShown] = useState<(BankDetails & { id: string }) | null>(null);
  const [dialog, setDialog] = useState<
    { kind: "note"; note?: Note } | { kind: "bank" | "edit" | "qr"; bank?: BankDetails & { id: string } } | null
  >(null);
  const { busy, error, errorCode, notice, run, setNotice } = useAction();
  const quiet = { refresh: false } as const;

  const load = () =>
    run(
      async () => {
        setContent(await api<Content>(`/api/people/${personId}/prive`));
      },
      "",
      quiet,
    );
  useEffect(() => {
    const onHidden = () => document.hidden && setShown(null);
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, []);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const fetchBank = (id: string) => api<BankDetails>(`${PATH}/comptes/${id}/afficher`, { body: {} });
  const reveal = (id: string, use: (bank: BankDetails & { id: string }) => void) =>
    run(async () => use({ ...(await fetchBank(id)), id }), "", quiet);
  // Safari n'accepte de copier que pendant le geste : on lui remet la promesse, sans attendre la réponse d'abord.
  const copy = (id: string) => {
    const iban = fetchBank(id).then((bank) => bank.iban);
    const blob = iban.then((text) => new Blob([text], { type: "text/plain" }));
    const written = navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    return run(() => Promise.all([iban, written]), "IBAN copié.", quiet);
  };
  const remove = async (id: string, question: string) => {
    if (!window.confirm(question)) return;
    if (await run(() => api(`${PATH}/${id}`, { method: "DELETE" }), "", quiet)) {
      setShown(null);
      if (await load()) setNotice("Effacé.");
    }
  };
  const done = async () => {
    setDialog(null);
    setShown(null);
    if (await load()) setNotice("Enregistré.");
  };

  return (
    <details
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        setOpen(next);
        if (next && !content && !busy) void load();
        if (!next) {
          setContent(null);
          setShown(null);
        }
      }}
    >
      <summary className={styles.summary}>Notes privées et coordonnées bancaires</summary>
      <div className="stack">
        <p className="tiny muted">Chiffré dans SYLAS. Jamais dans iCloud, un export, la recherche ou une IA.</p>
        <Feedback error={error} code={errorCode} notice={notice} />
        {!content && error && (
          <div>
            <button type="button" className="btn small" disabled={busy} onClick={() => void load()}>
              Réessayer
            </button>
          </div>
        )}
        {content && (
          <>
            <section aria-labelledby="prive-notes">
              <h3 id="prive-notes" className="lbl tiny">
                Notes privées
              </h3>
              <ul className={styles.rows}>
                {content.notes.map((n, i) => (
                  <li key={n.id} className={styles.row}>
                    <span className={styles.text}>
                      <span className={styles.label}>{formatDayYear(n.updatedAt.slice(0, 10))}</span>
                      <span className={styles.note}>{n.text}</span>
                    </span>
                    <span className="cluster">
                      <button type="button" className="btn small" onClick={() => setDialog({ kind: "note", note: n })}>
                        Modifier<span className="sr"> la note {i + 1}</span>
                      </button>
                      <button
                        type="button"
                        className="btn small danger"
                        disabled={busy}
                        onClick={() => void remove(n.id, "Effacer cette note privée ?")}
                      >
                        Effacer<span className="sr"> la note {i + 1}</span>
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn small" onClick={() => setDialog({ kind: "note" })}>
                Ajouter une note privée
              </button>
            </section>
            <section aria-labelledby="prive-comptes">
              <h3 id="prive-comptes" className="lbl tiny">
                Coordonnées bancaires
              </h3>
              <ul className={styles.rows}>
                {content.banks.map((b) => {
                  const visible = shown?.id === b.id ? shown : null;
                  return (
                    <li key={b.id} className={styles.row}>
                      <span className={styles.text}>
                        <span className={styles.label}>
                          {b.holder}
                          {b.bank && ` · ${b.bank}`} · {b.currency}
                        </span>
                        <span className="mono">{visible ? formatIban(visible.iban) : b.masked}</span>
                        {visible?.bic && <span className="tiny muted"> · BIC {visible.bic}</span>}
                      </span>
                      <span className="cluster">
                        <button
                          type="button"
                          className="btn small"
                          disabled={busy}
                          aria-pressed={Boolean(visible)}
                          onClick={() => (visible ? setShown(null) : void reveal(b.id, setShown))}
                        >
                          {visible ? "Masquer" : "Afficher"}
                          <span className="sr"> l&apos;IBAN {b.masked}</span>
                        </button>
                        <button type="button" className="btn small" disabled={busy} onClick={() => void copy(b.id)}>
                          Copier<span className="sr"> l&apos;IBAN {b.masked}</span>
                        </button>
                        <button
                          type="button"
                          className="btn small"
                          disabled={busy}
                          onClick={() => void reveal(b.id, (bank) => setDialog({ kind: "qr", bank }))}
                        >
                          QR…<span className="sr"> de virement vers {b.masked}</span>
                        </button>
                        <button
                          type="button"
                          className="btn small"
                          disabled={busy}
                          onClick={() => void reveal(b.id, (bank) => setDialog({ kind: "edit", bank }))}
                        >
                          Modifier<span className="sr"> le compte {b.masked}</span>
                        </button>
                        <button
                          type="button"
                          className="btn small danger"
                          disabled={busy}
                          onClick={() => void remove(b.id, `Effacer le compte ${b.masked} ?`)}
                        >
                          Effacer<span className="sr"> le compte {b.masked}</span>
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="btn small" onClick={() => setDialog({ kind: "bank" })}>
                Ajouter un compte
              </button>
            </section>
            {/* Un compte ajouté, corrigé ou retiré change ce qui se propose : la clé relit la liste. */}
            {financesOn && <PersonOperations key={content.banks.map((b) => b.id + b.masked).join()} personId={personId} />}
          </>
        )}
      </div>
      <Dialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={dialog?.kind === "note" ? "Note privée" : dialog?.kind === "qr" ? "QR de virement" : "Coordonnées bancaires"}
        subtitle={dialog?.kind === "qr" ? undefined : name}
      >
        {dialog?.kind === "note" ? (
          <NoteForm personId={personId} note={dialog.note} onDone={() => void done()} />
        ) : dialog?.kind === "qr" ? (
          (qrUnavailable(dialog.bank!) ?? <TransferQr bank={dialog.bank!} />)
        ) : dialog ? (
          <BankForm personId={personId} name={name} edit={dialog.bank} onDone={() => void done()} />
        ) : null}
      </Dialog>
    </details>
  );
}

function NoteForm({ personId, note, onDone }: { personId: string; note?: Note; onDone: () => void }) {
  const { busy, error, errorCode, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const body = { personId, id: note?.id ?? null, text: String(data.get("text")) };
        if (await run(() => api(`${PATH}/notes`, { body }), "", { refresh: false })) onDone();
      })}
    >
      <label className="field">
        <span>Texte</span>
        <textarea className="textarea" name="text" required maxLength={5000} rows={6} defaultValue={note?.text ?? ""} />
      </label>
      <Feedback error={error} code={errorCode} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}
