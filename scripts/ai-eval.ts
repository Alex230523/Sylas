/**
 * npm run ai:eval — rejoue le jeu de test du tri des mails contre la VRAIE
 * API Claude (clé de Réglages › IA ou ANTHROPIC_API_KEY), avec le prompt et
 * le modèle actuels, et dit si le tri reste au niveau attendu.
 *
 * À lancer avant d'activer un changement du prompt (src/ai/prompts/triage-mail.ts)
 * ou du modèle de l'usage « tri » (src/ai/models.ts). Sur le NAS :
 *   docker compose run --rm worker npm run ai:eval -- --avec-corrections
 *
 * Options :
 *   --avec-corrections  ajoute les mails dont Alex a corrigé le tri (lus dans
 *                       sa base, jamais copiés ailleurs ; affichés par numéro)
 *   --cas <id,id>       seulement ces cas du jeu de test
 *   --limite <n>        seulement les n premiers cas
 *   --details           montre chaque critère raté (attendu / obtenu)
 *   --modele <f:m>      évalue un autre modèle que celui du tri (lot 18), par
 *                       exemple `ollama:qwen3:8b` ou `anthropic:claude-sonnet-5-5` ;
 *                       la politique des données s'applique (Ollama activé,
 *                       données « de tiers » permises). Un modèle local ne
 *                       s'adopte dans Réglages › IA qu'après ce jeu de test.
 *
 * Coût : une centaine d'appels à Claude Haiku, quelques centimes, comptés dans
 * le plafond du mois (usage « Jeu de test du tri » dans Réglages › IA).
 * Code de sortie 1 si un critère passe sous son seuil (src/ai/eval/score.ts).
 */
import { createPool } from "../src/lib/db";
import { databaseUrl, encryptionKeyring } from "../src/lib/env";
import { listContexts } from "../src/lib/contexts/contexts";
import { AiUnavailableError, callClaudeJson } from "../src/ai/gateway";
import {
  TRIAGE_PROMPT_VERSION,
  triageJsonSchema,
  triageResultSchema,
  triageSystemPrompt,
  triageUserContent,
  type TriageMailInput,
} from "../src/ai/prompts/triage-mail";
import { PURPOSES } from "../src/ai/models";
import { parseTarget, targetKey } from "../src/ai/policy";
import { TRIAGE_CASES, type TriageExpectation } from "../src/ai/eval/triage-cases";
import {
  belowThreshold,
  caseInput,
  CRITERIA,
  CRITERIA_LABELS,
  failedScores,
  scoreCase,
  summarize,
  THRESHOLDS,
  type CaseResult,
} from "../src/ai/eval/score";
import { correctedMailsForEval } from "../src/domains/mail/triage";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const withCorrections = args.includes("--avec-corrections");
const details = args.includes("--details");
const only = option("--cas")
  ?.split(",")
  .map((s) => s.trim());
const limit = Number(option("--limite") ?? 0);
const forced = option("--modele");
const target = forced ? parseTarget(forced) : undefined;
if (forced && !target) {
  console.error(`Modèle illisible : « ${forced} ». Attendu : ollama:<nom> ou anthropic:<modèle Claude>.`);
  process.exit(2);
}

const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-ai-eval", max: 2 });
const deps = { keyring: encryptionKeyring() };

type Run = { id: string; input: TriageMailInput; expect: TriageExpectation };

try {
  let runs: Run[] = TRIAGE_CASES.filter((c) => !only || only.includes(c.id)).map((c) => ({
    id: c.id,
    input: caseInput(c),
    expect: c.expect,
  }));
  if (limit > 0) runs = runs.slice(0, limit);
  if (withCorrections) {
    const corrected = await correctedMailsForEval(pool);
    // Le contenu de ces mails n'est jamais affiché : seulement un numéro.
    runs.push(
      ...corrected.map((m, i) => ({
        id: `correction-${i + 1}`,
        input: m.input,
        expect: { type: m.expected.type, urgency: m.expected.urgency, context: m.expected.context, dueOn: m.expected.dueOn },
      })),
    );
  }

  const contexts = (await listContexts(pool)).filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }));
  const contextIds = contexts.map((c) => c.id);
  const system = triageSystemPrompt(contexts);
  const jsonSchema = triageJsonSchema(contextIds);
  const schema = triageResultSchema(contextIds);

  console.log(
    `Jeu de test du tri : ${runs.length} cas, prompt ${TRIAGE_PROMPT_VERSION}, modèle ${target ? targetKey(target) : PURPOSES.tri.model}.\n`,
  );
  const results: CaseResult[] = [];
  let cost = 0;
  for (const run of runs) {
    try {
      const { value, costUsd } = await callClaudeJson(
        pool,
        deps,
        {
          purpose: "evaluation",
          system,
          messages: [{ role: "user", content: triageUserContent(run.input) }],
          jsonSchema,
          maxTokens: 800,
          actor: "owner",
          target: target ?? undefined,
        },
        (raw) => schema.parse(raw),
      );
      cost += costUsd;
      const scores = scoreCase(run.expect, value);
      results.push({ id: run.id, scores });
      const missed = CRITERIA.filter((c) => scores[c] === false);
      process.stdout.write(missed.length ? "×" : "·");
      if (details && missed.length) {
        const shown = (c: (typeof CRITERIA)[number]) => {
          const got = c === "parcel" ? (value.parcel?.status ?? null) : c === "appRequest" ? (value.appRequest?.app ?? null) : value[c];
          return `${CRITERIA_LABELS[c]} : attendu ${JSON.stringify(run.expect[c])}, obtenu ${JSON.stringify(got)}`;
        };
        console.log(`\n  ${run.id} — ${missed.map(shown).join(" ; ")}`);
      }
    } catch (error) {
      // Plafond atteint ou clé absente : inutile de continuer.
      if (error instanceof AiUnavailableError) throw error;
      results.push({ id: run.id, scores: failedScores(run.expect), error: error instanceof Error ? error.message : String(error) });
      process.stdout.write("!");
      if (details) console.log(`\n  ${run.id} — appel en échec : ${error instanceof Error ? error.message : error}`);
    }
  }

  const summary = summarize(results);
  console.log("\n\nCritère                 Réussis    Taux   Seuil");
  for (const criterion of CRITERIA) {
    const s = summary[criterion];
    if (!s.checked) continue;
    const mark = s.rate >= THRESHOLDS[criterion] ? "ok" : "SOUS LE SEUIL";
    console.log(
      `${CRITERIA_LABELS[criterion].padEnd(22)} ${`${s.passed}/${s.checked}`.padStart(8)} ${`${Math.round(s.rate * 100)} %`.padStart(7)} ${`${Math.round(THRESHOLDS[criterion] * 100)} %`.padStart(7)}  ${mark}`,
    );
  }
  const errors = results.filter((r) => r.error).length;
  if (errors) console.log(`\n${errors} appel(s) en échec (comptés comme ratés).`);
  console.log(`\nCoût : ${cost.toFixed(4)} USD.`);
  const below = belowThreshold(summary);
  if (below.length) {
    console.log(`\nÉCHEC : ${below.map((c) => CRITERIA_LABELS[c]).join(", ")} sous le seuil. Ne pas activer ce prompt ni ce modèle.`);
    process.exitCode = 1;
  } else {
    console.log("\nRéussi : tous les critères atteignent leur seuil.");
  }
} finally {
  await pool.end();
}
