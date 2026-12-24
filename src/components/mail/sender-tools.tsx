"use client";

import { useEffect, useState } from "react";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { openComposer } from "./composer/composer-host";
import type { SenderPanel } from "@/domains/mail/sender-panel";
import type { RulePreview, RuleResult } from "@/domains/mail/rules";

/**
 * Classer, bloquer, se désabonner (V7 M5 et M6, étape 11A). Chaque fenêtre dit la portée et le nombre de mails
 * concernés avant d'agir, ce qui se passe dans SYLAS et ce qui se passe chez le fournisseur.
 */
export type ClassifyTargets = { id: string; label: string; options: { value: string; label: string }[] }[];
export type SenderToolKind = "classer" | "bloquer" | "desabonner";

const TITLES: Record<SenderToolKind, string> = {
  classer: "Classer",
  bloquer: "Bloquer l'expéditeur",
  desabonner: "Se désabonner",
};
const day = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", timeZone: "Europe/Brussels" });
const mails = (n: number) => `${n} mail${n > 1 ? "s" : ""}`;

export function SenderToolDialog({
  kind,
  mailId,
  targets,
  onClose,
  onSwitch,
}: {
  kind: SenderToolKind;
  mailId: string;
  targets: ClassifyTargets;
  onClose: () => void;
  onSwitch: (kind: SenderToolKind) => void;
}) {
  const [panel, setPanel] = useState<SenderPanel | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let live = true;
    api<SenderPanel>(`/api/mails/${mailId}/expediteur`).then(
      (p) => live && setPanel(p),
      (e: Error) => live && setFailed(e.message),
    );
    return () => {
      live = false;
    };
  }, [mailId]);
  return (
    <Dialog open onClose={onClose} title={TITLES[kind]} subtitle={panel?.address ?? undefined}>
      {failed ? (
        <p role="alert" className="error-text">
          {failed}
        </p>
      ) : !panel ? (
        <p role="status">Lecture…</p>
      ) : kind === "classer" ? (
        <Classify mailId={mailId} panel={panel} targets={targets} />
      ) : kind === "bloquer" ? (
        <Block mailId={mailId} panel={panel} onClose={onClose} />
      ) : (
        <Unsubscribe mailId={mailId} panel={panel} onClose={onClose} onBlock={() => onSwitch("bloquer")} />
      )}
    </Dialog>
  );
}

type Scope = "thread" | "address" | "domain";

function ScopeChoice({
  name,
  value,
  current,
  label,
  hint,
  disabled,
  onPick,
}: {
  name: string;
  value: Scope;
  current: Scope;
  label: string;
  hint: string;
  disabled?: boolean;
  onPick: (scope: Scope) => void;
}) {
  return (
    <label className="snooze-choice">
      <input type="radio" name={name} value={value} checked={current === value} disabled={disabled} onChange={() => onPick(value)} />
      <span>
        <strong>{label}</strong> <span className="muted">· {hint}</span>
      </span>
    </label>
  );
}

function Classify({ mailId, panel, targets }: { mailId: string; panel: SenderPanel; targets: ClassifyTargets }) {
  const [scope, setScope] = useState<Scope>("thread");
  const [target, setTarget] = useState("");
  const [preview, setPreview] = useState<RulePreview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [existing, setExisting] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [done, setDone] = useState<RuleResult | null>(null);
  const { busy, error, notice, run } = useAction();
  const [genre, cible] = target.split(":");

  // Le nombre se relit à chaque choix ; une réponse en retard sur un choix plus récent est ignorée.
  useEffect(() => {
    if (!target) return;
    let live = true;
    const [kind, id] = target.split(":");
    api<RulePreview>(`/api/mails/${mailId}/classement?${new URLSearchParams({ portee: scope, genre: kind!, cible: id! })}`).then(
      (p) => live && setPreview(p),
      (e: Error) => live && setPreviewError(e.message),
    );
    return () => {
      live = false;
    };
  }, [mailId, scope, target]);
  const change = (next: { scope?: Scope; target?: string }) => {
    setPreview(null);
    setPreviewError("");
    setDone(null);
    setAccepted(false);
    if (next.scope) setScope(next.scope);
    if (next.target !== undefined) setTarget(next.target);
  };

  return (
    <form
      className="stack"
      onSubmit={submitHandler(async () => {
        let result: RuleResult | null = null;
        const ok = await run(async () => {
          result = await api<RuleResult>("/api/mails/regles", {
            body: { mailId, scope, kind: genre, targetId: cible, retroactive: existing, acceptShared: accepted },
          });
        }, "Classement enregistré.");
        if (ok) setDone(result);
      })}
    >
      <p className="tiny soft">
        Aujourd&apos;hui :{" "}
        {[panel.project && `${panel.project.label} (${panel.project.why})`, ...panel.categories.map((c) => `${c.label} (${c.why})`)]
          .filter(Boolean)
          .join(" · ") || "aucun classement"}
        .
      </p>
      <label className="field">
        <span>Projet ou catégorie</span>
        <select className="select" value={target} required onChange={(e) => change({ target: e.target.value })}>
          <option value="" disabled>
            Choisir…
          </option>
          {targets.map((group) => (
            <optgroup key={group.id} label={group.label}>
              {group.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <fieldset className="stack snooze-choices">
        <legend className="tiny">Pour</legend>
        <ScopeChoice
          name="portee"
          value="thread"
          current={scope}
          label="Ce fil"
          hint="ses réponses aussi"
          onPick={(s) => change({ scope: s })}
        />
        {panel.address && (
          <>
            <ScopeChoice
              name="portee"
              value="address"
              current={scope}
              label="Cette adresse"
              hint={panel.address}
              onPick={(s) => change({ scope: s })}
            />
            <ScopeChoice
              name="portee"
              value="domain"
              current={scope}
              label="Tout le domaine"
              hint={panel.domain!.slice(1)}
              onPick={(s) => change({ scope: s })}
            />
          </>
        )}
      </fieldset>
      {scope !== "thread" && (
        <label className="snooze-choice">
          <input type="checkbox" checked={existing} onChange={(e) => setExisting(e.target.checked)} />
          <span>Aussi pour les mails déjà là</span>
        </label>
      )}
      {preview?.shared && (
        <label className="snooze-choice">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          <span>
            <strong>{panel.domain!.slice(1)} est partagé par beaucoup de monde.</strong> Je veux quand même classer tous ses expéditeurs.
          </span>
        </label>
      )}
      <p role="status" className="tiny">
        {previewError ||
          (!target
            ? "Choisis d'abord où classer."
            : done
              ? `${mails(done.mails)} changé${done.mails > 1 ? "s" : ""}.`
              : !preview
                ? "Calcul…"
                : [
                    existing || scope === "thread"
                      ? `${mails(preview.changes)} déjà là ${preview.changes > 1 ? "changeront" : "changera"}`
                      : "Aucun mail déjà là ne change",
                    preview.kept > 0 && (existing || scope === "thread")
                      ? `${mails(preview.kept)} ${preview.kept > 1 ? "gardent" : "garde"} un choix plus précis`
                      : null,
                    preview.replaces && `la règle actuelle (${preview.replaces}) est remplacée`,
                    "les prochains suivront",
                  ]
                    .filter(Boolean)
                    .join(" · ") + ". Rien ne bouge chez le fournisseur.")}
      </p>
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy || !preview || Boolean(done) || (preview.shared && !accepted)}>
          Classer
        </button>
        {done?.undo && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={async () => {
              if (await run(() => api("/api/mails/regles/annuler", { body: done.undo }), "Classement annulé.")) change({ target: "" });
            }}
          >
            Annuler ce classement
          </button>
        )}
      </div>
    </form>
  );
}

function Block({ mailId, panel, onClose }: { mailId: string; panel: SenderPanel; onClose: () => void }) {
  const [scope, setScope] = useState<Scope>("address");
  const [move, setMove] = useState(true);
  const { busy, error, run } = useAction();
  if (!panel.address) return <p>Ce mail n&apos;a pas d&apos;expéditeur connu.</p>;
  if (panel.own) return <p>C&apos;est une de tes adresses : elle ne se bloque pas.</p>;
  const count = scope === "domain" ? panel.inbox.domain : panel.inbox.address;
  const noDomain = panel.sharedDomain
    ? "partagé par beaucoup de monde : seule l'adresse se bloque"
    : panel.ownDomain
      ? "c'est aussi le tien"
      : null;
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async () => {
        if (await run(() => api("/api/mails/bloques", { body: { mailId, scope, moveExisting: move && count > 0 } }))) onClose();
      })}
    >
      <p>
        Ses prochains mails iront dans les Indésirables dès leur arrivée, sans tri ni notification. Rien n&apos;est supprimé et il n&apos;en
        saura rien.
      </p>
      {panel.blocked && <p className="tiny soft">Cet expéditeur est déjà bloqué.</p>}
      <fieldset className="stack snooze-choices">
        <legend className="tiny">Bloquer</legend>
        <ScopeChoice name="blocage" value="address" current={scope} label="Cette adresse" hint={panel.address} onPick={setScope} />
        <ScopeChoice
          name="blocage"
          value="domain"
          current={scope}
          label="Tout le domaine"
          hint={`${panel.domain!.slice(1)}${noDomain ? `, ${noDomain}` : ""}`}
          disabled={Boolean(noDomain)}
          onPick={setScope}
        />
      </fieldset>
      {count > 0 && (
        <label className="snooze-choice">
          <input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} />
          <span>Ranger aussi {count > 1 ? `ses ${count} mails` : "son mail"} de la boîte de réception (annulable 20 secondes)</span>
        </label>
      )}
      <p className="tiny soft">
        Le blocage vit dans SYLAS : Gmail et Outlook reçoivent le rangement, pas de règle. Il se retire dans Réglages › Mails.
      </p>
      <Feedback error={error} />
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
          Bloquer
        </button>
      </div>
    </form>
  );
}

function Unsubscribe({
  mailId,
  panel,
  onClose,
  onBlock,
}: {
  mailId: string;
  panel: SenderPanel;
  onClose: () => void;
  onBlock: () => void;
}) {
  const { busy, error, notice, run } = useAction();
  const { link, mail } = panel.unsubscribe;
  const start = async (method: "link" | "mail") => {
    let compositionId: string | null = null;
    const ok = await run(
      async () => {
        compositionId = (await api<{ compositionId: string | null }>("/api/mails/desabonnement", { body: { mailId, method } }))
          .compositionId;
      },
      method === "link" ? "Page ouverte dans un nouvel onglet : termine là-bas. La date est notée." : "",
    );
    if (ok && compositionId) {
      onClose();
      openComposer(compositionId);
    }
  };
  return (
    <div className="stack">
      {panel.unsubscribed && (
        <p className="tiny">
          Désabonnement commencé le {day.format(new Date(panel.unsubscribed.at))}
          {panel.unsubscribed.since > 0
            ? ` : ${mails(panel.unsubscribed.since)} ${panel.unsubscribed.since > 1 ? "sont arrivés" : "est arrivé"} plus de deux jours après.`
            : "."}
        </p>
      )}
      {!link && !mail && (
        <p>
          Ce mail ne propose pas de désabonnement sûr. Tu peux bloquer l&apos;expéditeur : ses prochains mails iront dans les Indésirables.
        </p>
      )}
      {link && (
        <>
          <p>
            La page de désabonnement est sur <strong className="mono">{link.host}</strong>. L&apos;ouvrir montre à l&apos;expéditeur que tu
            lis ses mails.
          </p>
          {link.foreign && (
            <p className="tiny" role="note">
              Ce domaine n&apos;est pas celui de l&apos;expéditeur ({panel.domain?.slice(1)}). C&apos;est courant pour une lettre envoyée
              par un prestataire ; dans le doute, bloque plutôt.
            </p>
          )}
          <div className="cluster">
            <a className="btn primary" href={link.url} target="_blank" rel="noopener noreferrer" onClick={() => void start("link")}>
              Ouvrir la page<span className="sr"> de désabonnement (nouvel onglet)</span>
            </a>
          </div>
        </>
      )}
      {mail && (
        <>
          <p>
            Un mail à <strong className="mono">{mail.to}</strong> suffit{link ? " aussi" : ""}. SYLAS le prépare, tu l&apos;envoies.
          </p>
          <div className="cluster">
            <button type="button" className="btn" disabled={busy} onClick={() => void start("mail")}>
              Préparer le mail
            </button>
          </div>
        </>
      )}
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="button" className="btn" onClick={onBlock}>
          Bloquer plutôt…
        </button>
      </div>
    </div>
  );
}

/** Les mêmes gestes depuis un fil ouvert ou la page d'un mail. */
export function SenderTools({
  mailId,
  spamIds,
  inSpam,
  canUnsubscribe,
  targets,
}: {
  mailId: string;
  /** Les mails reçus du fil : ce que « spam » déplace. */
  spamIds: string[];
  inSpam: boolean;
  canUnsubscribe: boolean;
  targets: ClassifyTargets;
}) {
  const [tool, setTool] = useState<SenderToolKind | null>(null);
  const { busy, error, run } = useAction();
  return (
    <div className="cluster" role="group" aria-label="Classement et expéditeur">
      <button type="button" className="btn small" onClick={() => setTool("classer")}>
        Classer…
      </button>
      {spamIds.length > 0 && (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api("/api/mails/gerer", { body: { mailIds: spamIds, action: inSpam ? "unspam" : "spam" } }))}
        >
          {inSpam ? "Ce n'est pas du spam" : "Signaler comme spam"}
        </button>
      )}
      <button type="button" className="btn small" onClick={() => setTool("bloquer")}>
        Bloquer…
      </button>
      {canUnsubscribe && (
        <button type="button" className="btn small" onClick={() => setTool("desabonner")}>
          Se désabonner…
        </button>
      )}
      <Feedback error={error} />
      {tool && (
        <SenderToolDialog key={tool} kind={tool} mailId={mailId} targets={targets} onClose={() => setTool(null)} onSwitch={setTool} />
      )}
    </div>
  );
}
