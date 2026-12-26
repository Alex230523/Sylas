import { readFileSync } from "node:fs";
import { createWhisperTranscriber } from "../src/connectors/transcription/whisper";
import { passagesOf } from "../src/domains/messages/transcript-text";
import { transcriptionService } from "../src/lib/env";

/**
 * Mesurer le moteur de transcription sur un son choisi (runbook transcription-des-vocaux) : temps et texte obtenu. Rien
 * n'est enregistré ; le texte ne s'affiche que dans ce terminal. Le son se donne par l'entrée standard ou par un chemin.
 */
const service = transcriptionService();
if (!service) throw new Error("SYLAS_TRANSCRIPTION_URL est vide : le moteur n'est pas réglé.");
const bytes = readFileSync(process.argv[2] ?? 0);
const start = Date.now();
const { language, segments } = await createWhisperTranscriber(service).transcribe(bytes);
const passages = passagesOf(segments);
console.log(`Modèle : ${service.model}`);
console.log(`Temps : ${((Date.now() - start) / 1000).toFixed(1)} s`);
console.log(`Langue : ${language ?? "inconnue"}`);
console.log(`Passages : ${passages.length}, dont ${passages.filter((p) => p.unsure).length} incertain(s)`);
console.log(passages.map((p) => (p.unsure ? `[incertain] ${p.text}` : p.text)).join("\n"));
for (const s of segments)
  console.log(
    "MOTS",
    s.confidence?.toFixed(2),
    s.silence?.toFixed(2),
    JSON.stringify(s.words?.filter((w) => w.probability < 0.6).map((w) => [w.text, Number(w.probability.toFixed(2))])),
  );
