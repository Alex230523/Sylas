import { createBergamotTranslator } from "../src/connectors/translation/bergamot";
import { detectLanguage, LANGUAGE_NAMES, type Language } from "../src/domains/messages/language";
import { translateAll } from "../src/domains/messages/translate-text";
import { translationService } from "../src/lib/env";

/**
 * Essaie le traducteur local sur des messages inventés, dans tous ses sens (V7, étape 17D) : temps, texte, et ce que SYLAS
 * signale. Échoue si un fait se perd là où il doit rester. Utilisé par la CI ; ne lit ni la base ni aucun vrai message.
 */
const SAMPLES: [Language, Language, string, RegExp][] = [
  ["nl", "fr", "Hoi Alex, kan je zaterdag om 10u30 aan de sporthal zijn?", /samedi.*10/i],
  ["nl", "fr", "De training van morgen gaat niet door, de zaal is bezet.", /demain/i],
  ["nl", "fr", "Kunt u bevestigen dat de subsidie van 3.400 euro werd gestort op 12/11?", /3\u00a0400 euros.*12\/11/],
  [
    "nl",
    "fr",
    "Bekijk https://club.example.test/plan?dag=3 en laat iets weten vóór 15 januari.",
    /https:\/\/club\.example\.test\/plan\?dag=3.*15 janvier/,
  ],
  ["en", "fr", "I'll send you the invoice for €1,250.50 later today.", /1\u00a0250,50/],
  ["en", "fr", "Don't tell Thomas we're planning a surprise at 3 pm.", /Thomas/],
  ["de", "fr", "Kannst du am Samstag um 10:30 Uhr in der Halle sein?", /samedi/i],
  ["fr", "nl", "Salut Thomas, je serai là samedi à 10 h 30.", /Thomas.*zaterdag.*10.30/i],
  ["fr", "en", "Merci pour la facture de 1 250,50 €, je la paie avant le 15 janvier.", /1,250\.50/],
  ["fr", "de", "Le match commence samedi à 14 h, viens avec ton fauteuil.", /Samstag.*14/],
];

const service = translationService();
if (!service) throw new Error("SYLAS_TRANSLATION_URL manque.");
const translator = createBergamotTranslator(service);
let wrong = 0;
for (const [from, to, text, expected] of SAMPLES) {
  const start = Date.now();
  const [done] = await translateAll((texts) => translator.translate({ from, to, texts }), [text], from, to);
  const ok = expected.test(done!.text) && detectLanguage(text) === from;
  if (!ok) wrong++;
  const flagged = done!.missing.length ? ` (à vérifier : ${done!.missing.map((m) => m.value).join(", ")})` : "";
  console.log(
    `${ok ? "bon " : "RATÉ"} ${String(Date.now() - start).padStart(5)} ms  ${LANGUAGE_NAMES[from]} → ${LANGUAGE_NAMES[to]}\n  ${text}\n  ${done!.text}${flagged}`,
  );
}
if (wrong) process.exitCode = 1;
