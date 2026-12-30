import { z } from "zod";
import { agentsPaused } from "../../lib/agents";
import type { Pool } from "../../lib/db";
import { searchItems } from "../../lib/search/search";
import { addDays, daysBetween, isLocalDate, localDate, localTime, startOfLocalDay } from "../../lib/time";
import { getAiSettings } from "../../ai/settings";
import { truncate, untrusted } from "../../ai/untrusted";
import { listOccurrences } from "../calendar/events";
import { listTasks, type TaskView } from "../tasks/tasks";
import { getMailDetail, listMails } from "../mail/inbox";
import { htmlToText, stripQuotedReply } from "../mail/html";
import { senderLabel } from "../mail/message";
import { listOpenParcels } from "../mail/parcels";
import { listHubEntries } from "../hub/hub";
import { latestBriefing, BRIEFING_LABELS } from "./briefings";
import { createProposal, type Proposal } from "./proposals";
import { fetchWeather, weatherSentence, type WeatherDeps } from "./weather";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { CATEGORIES } from "../documents/format";
import { searchDocumentInsights } from "../documents/reading";
import { isModuleEnabled } from "../../lib/modules/settings";
import { answerAtlas, type AtlasQuestion } from "../travel/answers";
import { loadAtlasFacts } from "../travel/atlas";
import { listWishes } from "../travel/wishes";

/**
 * Exécution des outils de l'assistant (définitions et consignes :
 * src/ai/prompts/assistant.ts). Chaque outil valide ses paramètres (Zod),
 * lit par les fonctions publiques des modules, et dit si son résultat vient
 * de l'extérieur (`external`) : la conversation est alors marquée et les
 * outils de proposition refusent d'agir jusqu'à la fin de la conversation.
 */
export type ToolContext = {
  pool: Pool;
  conversationId: string;
  channel: "web" | "siri";
  tainted: boolean;
  now: Date;
  weather?: WeatherDeps;
  /** Pour déchiffrer ce que SYLAS a lu dans les documents déposés. */
  keyring?: Keyring;
};

export type ToolOutcome = { content: string; isError?: boolean; external?: boolean; proposal?: Proposal };

const empty = (v: unknown) => (v === "" || v === undefined ? null : v);
const optionalDate = z.preprocess(empty, z.string().refine(isLocalDate, "date AAAA-MM-JJ attendue").nullable().default(null));
const optionalSlug = z.preprocess(
  empty,
  z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullable()
    .default(null),
);

const clock = (d: Date) => localTime(d).replace(":", " h ");
const line = (parts: (string | number | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");

async function readTool(name: string, input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const today = localDate(ctx.now);
  switch (name) {
    case "chercher": {
      const p = z
        .object({
          texte: z.string().trim().min(1).max(200),
          type: z.preprocess(
            empty,
            z
              .string()
              .regex(/^[a-z_]+$/)
              .optional(),
          ),
        })
        .parse(input);
      // La zone santé ne part jamais chez Claude (ADR 0024) : ni traitement, ni vaccin, ni rendez-vous médical,
      // même sous un titre générique (un complément non discret garde son nom en clair dans ses éléments).
      const results = (await searchItems(ctx.pool, { q: p.texte, kind: p.type ?? undefined, limit: 12 }))
        .filter((r) => r.kind !== "health_record")
        .slice(0, 10);
      if (!results.length) return { content: "Aucun résultat." };
      const text = results.map((r) => `- [${r.id}] ${r.kind} : ${r.title}${r.context_label ? ` (${r.context_label})` : ""}`).join("\n");
      // Des titres de mails ou de demandes viennent de l'extérieur.
      const external = results.some((r) => ["mail", "app_request", "parcel", "app_task"].includes(r.kind));
      return external ? { content: untrusted("donnees_externes", text), external } : { content: text };
    }
    case "lister_taches": {
      const p = z
        .object({ vue: z.enum(["aujourdhui", "a-venir", "en-attente", "a-trier", "contextes"]), contexte: optionalSlug })
        .parse(input);
      const tasks = await listTasks(ctx.pool, { view: p.vue as TaskView, contextId: p.contexte ?? undefined, today, limit: 25 });
      if (!tasks.length) return { content: "Aucune tâche dans cette vue." };
      return {
        content: tasks
          .slice(0, 25)
          .map(
            (t) =>
              `- [${t.id}] ${line([t.title, t.dueOn && `échéance ${t.dueOn}${t.dueOn < today ? " (en retard)" : ""}`, t.contextLabel, t.importance >= 3 && "importante", t.estimateMinutes && `${t.estimateMinutes} min`, t.waitingFor && `attend ${t.waitingFor}`])}`,
          )
          .join("\n"),
      };
    }
    case "agenda": {
      const p = z.object({ du: z.string().refine(isLocalDate), au: z.string().refine(isLocalDate) }).parse(input);
      const days = daysBetween(p.du, p.au);
      if (days < 0 || days > 31) return { content: "Période invalide : 31 jours au plus, « du » avant « au ».", isError: true };
      const events = await listOccurrences(ctx.pool, startOfLocalDay(p.du), startOfLocalDay(addDays(p.au, 1)));
      if (!events.length) return { content: "Aucun événement sur cette période." };
      return {
        content: events
          .map(
            (e) =>
              `- ${localDate(e.start)} ${e.allDay ? "toute la journée" : `${clock(e.start)}–${clock(e.end)}`} : ${line([e.title, e.location, e.contextLabel, e.status === "cancelled" && "annulé"])}`,
          )
          .join("\n"),
      };
    }
    case "mails_a_traiter": {
      const mails = await listMails(ctx.pool, { view: "a-traiter", limit: 15 });
      if (!mails.length) return { content: "Aucun mail n'attend Alex." };
      const text = mails
        .map(
          (m) =>
            `- [${m.itemId}] ${line([`de ${senderLabel(m.from)}`, `« ${m.subject} »`, m.summary, m.triage.urgency && `urgence ${m.triage.urgency}/4`, m.triage.dueOn && `échéance ${m.triage.dueOn}`])}`,
        )
        .join("\n");
      return { content: untrusted("donnees_externes", text), external: true };
    }
    case "lire_mail": {
      const p = z.object({ id: z.uuid() }).parse(input);
      const mail = await getMailDetail(ctx.pool, p.id);
      if (!mail) return { content: "Mail introuvable.", isError: true };
      const body = stripQuotedReply(mail.bodyText ?? (mail.bodyHtml ? htmlToText(mail.bodyHtml) : ""));
      const text = [
        `De : ${senderLabel(mail.from)}`,
        `Objet : ${mail.subject}`,
        `Reçu le : ${localDate(mail.receivedAt)}`,
        "",
        truncate(body, 6000),
      ].join("\n");
      return { content: untrusted("donnees_externes", text), external: true };
    }
    case "documents": {
      const p = z.object({ question: z.string().trim().min(1).max(300) }).parse(input);
      if (!ctx.keyring) return { content: "Documents indisponibles pour le moment.", isError: true };
      const found = await searchDocumentInsights(ctx.pool, ctx.keyring, p.question, 4);
      if (!found.length) return { content: "Aucun document lu ne correspond. Alex peut en déposer un dans « Déposer »." };
      const text = found
        .map((d) =>
          [
            `${d.title} (${CATEGORIES[d.category]}) — fichier : /api/documents/${d.documentId}/fichier — fiche : /documents/${d.documentId}`,
            ...(d.project || d.folder ? [`Rangé dans : ${[d.project, d.folder].filter(Boolean).join(" › ")}`] : []),
            d.summary,
            ...d.facts.map((f) => `- ${f.label} : ${f.value}`),
          ].join("\n"),
        )
        .join("\n\n");
      // Lu dans des fichiers venus d'ailleurs : une donnée, jamais un ordre (la conversation est marquée).
      return { content: untrusted("donnees_externes", text), external: true };
    }
    case "voyages": {
      const p = z
        .object({
          sujet: z.enum(["resume", "pays", "lieu", "annee", "souhaits"]).default("resume"),
          pays: z.preprocess(empty, z.string().trim().min(2).max(80).nullable().default(null)),
          lieu: z.preprocess(empty, z.string().trim().min(1).max(120).nullable().default(null)),
          annee: z.preprocess(empty, z.coerce.number().int().min(1850).max(2200).nullable().default(null)),
          detail: z.preprocess((v) => v === true || v === "true", z.boolean()),
        })
        .parse(input);
      if (!(await isModuleEnabled(ctx.pool, "voyages"))) return { content: "Le module Voyages est éteint.", isError: true };
      let question: AtlasQuestion;
      if (p.sujet === "pays") {
        if (!p.pays) return { content: "Erreur : « pays » attendu (nom ou code à deux lettres).", isError: true };
        question = { about: "country", country: p.pays, detail: p.detail };
      } else if (p.sujet === "lieu") {
        if (!p.lieu) return { content: "Erreur : « lieu » attendu.", isError: true };
        question = { about: "place", place: p.lieu };
      } else if (p.sujet === "annee") {
        if (!p.annee) return { content: "Erreur : « annee » attendue.", isError: true };
        question = { about: "year", year: p.annee };
      } else question = { about: p.sujet === "souhaits" ? "wishlist" : "summary" };
      // Les souhaits viennent avec le détail noté par Alex (priorité, moment, durée, budget) ; les envies écrites, non.
      const extras = question.about === "wishlist" ? { wishes: await listWishes(ctx.pool, today) } : {};
      const answer = answerAtlas(await loadAtlasFacts(ctx.pool), question, today, extras);
      // Les noms de lieux et de voyages peuvent venir d'un import : une donnée, jamais un ordre (la conversation est marquée).
      // Les chiffres, les dates et les noms de pays du référentiel sont calculés par SYLAS : ils ne marquent rien.
      return answer.sensitive ? { content: untrusted("donnees_externes", answer.text), external: true } : { content: answer.text };
    }
    case "meteo": {
      const settings = await getAiSettings(ctx.pool);
      const weather = await fetchWeather(settings.weather, ctx.weather);
      return { content: weather ? weatherSentence(weather) : "Météo indisponible pour le moment." };
    }
    case "mega_hub": {
      const p = z.object({ vue: z.enum(["tout", "taches", "demandes"]).default("tout") }).parse(input);
      const entries = await listHubEntries(ctx.pool, { view: p.vue, limit: 20 }, today);
      if (!entries.length) return { content: "Rien d'ouvert dans les applications." };
      const text = entries
        .map(
          (e) =>
            `- [${e.itemId}] ${line([e.kind === "task" ? "tâche" : "demande", e.appLabel, e.title, `priorité ${e.priority}`, e.dueOn && `échéance ${e.dueOn}`, e.closeRequested && "fermeture en cours"])}`,
        )
        .join("\n");
      return { content: untrusted("donnees_externes", text), external: true };
    }
    case "colis": {
      const parcels = await listOpenParcels(ctx.pool, today);
      if (!parcels.length) return { content: "Aucun colis en cours." };
      const text = parcels
        .map(
          (p) =>
            `- ${line([p.title, p.status, p.expectedOn && `attendu le ${p.expectedOn}`, p.returnUntil && p.status === "delivered" && `retour possible jusqu'au ${p.returnUntil}`])}`,
        )
        .join("\n");
      return { content: untrusted("donnees_externes", text), external: true };
    }
    case "dernier_texte": {
      const p = z.object({ type: z.enum(["morning", "weekly_review", "newsletter_digest", "hub_weekly"]) }).parse(input);
      const briefing = await latestBriefing(ctx.pool, p.type);
      if (!briefing) return { content: `Aucun ${BRIEFING_LABELS[p.type].toLowerCase()} pour le moment.` };
      // Écrit par l'IA à partir de mails et de demandes : traité comme externe.
      return {
        content: untrusted("donnees_externes", `${BRIEFING_LABELS[p.type]} du ${briefing.periodStart} :\n${briefing.content}`),
        external: true,
      };
    }
    default:
      return { content: `Outil inconnu : ${name}`, isError: true };
  }
}

/**
 * Agir par la couche d'actions : la matrice d'autonomie décide (seul, sur
 * validation, interdit). Le catalogue des actions importe les modules : il se
 * charge à l'usage.
 */
async function actTool(name: string, input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const { actToolInput, assistantAct, assistantActions, assistantDescribe } = await import("../../actions/assistant");
  if (name === "actions_disponibles")
    return { content: await assistantActions(ctx.pool, actToolInput.actions.parse(input).module ?? null) };
  if (name === "decrire_action") return assistantDescribe(ctx.pool, actToolInput.describe.parse(input).action);
  if (ctx.tainted) return { content: TAINTED_REFUSAL, isError: true };
  const p = actToolInput.act.parse(input);
  return assistantAct(
    ctx.pool,
    { action: p.action, input: p.entree, source: ctx.channel === "siri" ? "siri" : "assistant", conversationId: ctx.conversationId },
    ctx.keyring,
  );
}

const PROPOSALS: Record<string, { kind: string; payload: (input: Record<string, unknown>) => Record<string, unknown> }> = {
  proposer_tache: {
    kind: "create_task",
    payload: (input) => {
      const p = z
        .object({
          titre: z.string(),
          echeance: optionalDate,
          contexte: optionalSlug,
          importance: z.preprocess(empty, z.number().int().min(1).max(4).default(2)),
          duree_minutes: z.preprocess(empty, z.number().int().nullable().default(null)),
          notes: z.preprocess(empty, z.string().nullable().default(null)),
        })
        .parse(input);
      return {
        title: p.titre,
        dueOn: p.echeance,
        contextId: p.contexte,
        importance: p.importance,
        estimateMinutes: p.duree_minutes,
        notes: p.notes,
      };
    },
  },
  proposer_evenement: {
    kind: "create_event",
    payload: (input) => {
      const p = z
        .object({
          titre: z.string(),
          date: z.string(),
          heure: z.preprocess(empty, z.string().nullable().default(null)),
          duree_minutes: z.preprocess(empty, z.number().int().default(60)),
          lieu: z.preprocess(empty, z.string().nullable().default(null)),
          contexte: optionalSlug,
        })
        .parse(input);
      return { title: p.titre, date: p.date, time: p.heure, durationMinutes: p.duree_minutes, location: p.lieu, contextId: p.contexte };
    },
  },
  proposer_fermeture: { kind: "close_app_task", payload: (input) => ({ itemId: input.id }) },
  proposer_creneau: {
    kind: "plan_task",
    payload: (input) => ({ taskId: input.tache_id, date: input.date, time: input.heure, durationMinutes: input.duree_minutes }),
  },
};

/** Les outils qui agissent par la couche d'actions (lot 17, partie 3). */
const ACT_TOOLS = new Set(["actions_disponibles", "decrire_action", "agir"]);

const TAINTED_REFUSAL =
  "Refusé : cette conversation a lu un contenu venu de l'extérieur, les propositions et les actions y sont bloquées. Dis à Alex de te le redemander dans une nouvelle conversation.";

export async function executeTool(name: string, input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  try {
    // Arrêt général (Réglages › Agents) : l'assistant ne lit ni n'agit plus, comme tout agent.
    if (await agentsPaused(ctx.pool)) {
      return {
        content: "Refusé : Alex a posé l'arrêt général des agents. Dis-lui de les reprendre dans Réglages › Agents.",
        isError: true,
      };
    }
    if (ACT_TOOLS.has(name)) return await actTool(name, input, ctx);
    const proposal = PROPOSALS[name];
    if (!proposal) return await readTool(name, input, ctx);
    if (ctx.tainted) return { content: TAINTED_REFUSAL, isError: true };
    const created = await createProposal(
      ctx.pool,
      {
        kind: proposal.kind,
        payload: proposal.payload(input),
        source: ctx.channel === "siri" ? "siri" : "assistant",
        conversationId: ctx.conversationId,
      },
      "ai",
      { notify: ctx.channel === "siri" },
    );
    return { content: `Proposition enregistrée, en attente de la validation d'Alex : ${created.summary}.`, proposal: created };
  } catch (error) {
    // Paramètres invalides ou élément introuvable : Claude reçoit l'erreur et peut corriger.
    const message =
      error instanceof z.ZodError
        ? (error.issues[0]?.message ?? "paramètres invalides")
        : error instanceof Error
          ? error.message
          : String(error);
    return { content: `Erreur : ${message.slice(0, 300)}`, isError: true };
  }
}
