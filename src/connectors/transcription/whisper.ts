import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { TranscriptionError, type Transcriber } from "../../domains/messages/transcripts";

/**
 * Client du serveur de whisper.cpp, le moteur local de transcription (V7 MSG9, étape 17B, ADR 0066). Une seule route :
 * POST /inference. Le moteur tourne sur un réseau Docker sans accès à Internet : ni le son ni le texte ne sortent.
 *
 * `node:http` plutôt que `fetch` : le serveur ne répond qu'à la fin, et `fetch` abandonne au bout de cinq minutes sans
 * en-tête. Le nom envoyé est toujours « vocal » : le moteur écrit le nom reçu dans son journal.
 */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 30 * 60_000;

const reply = z.object({
  language: z.string().max(40).optional(),
  segments: z
    .array(
      z.object({
        text: z.string(),
        start: z.number().optional(),
        avg_logprob: z.number().nullish(),
        no_speech_prob: z.number().nullish(),
        words: z.array(z.object({ word: z.string(), probability: z.number() })).nullish(),
      }),
    )
    .max(20_000),
});

function form(bytes: Buffer): { body: Buffer; type: string } {
  const boundary = `sylas-${randomBytes(16).toString("hex")}`;
  const fields = {
    response_format: "verbose_json",
    language: "auto",
    temperature: "0",
    no_language_probabilities: "true",
    split_on_word: "true",
  };
  const head = Object.entries(fields)
    .map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)
    .join("");
  const file = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="vocal"\r\nContent-Type: application/octet-stream\r\n\r\n`;
  return {
    body: Buffer.concat([Buffer.from(head + file), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]),
    type: `multipart/form-data; boundary=${boundary}`,
  };
}

export function createWhisperTranscriber(options: { url: string; model: string; timeoutMs?: number }): Transcriber {
  const target = new URL(`${options.url}/inference`);
  const send = target.protocol === "https:" ? httpsRequest : httpRequest;
  return {
    model: options.model,
    async transcribe(bytes) {
      const { body, type } = form(bytes);
      const { status, raw } = await new Promise<{ status: number; raw: string }>((resolve, reject) => {
        let connected = false;
        const timer = setTimeout(() => {
          reject(new TranscriptionError("delai"));
          call.destroy();
        }, options.timeoutMs ?? TIMEOUT_MS);
        const fail = (error: TranscriptionError) => {
          clearTimeout(timer);
          reject(error);
        };
        const call = send(
          target,
          { method: "POST", agent: false, headers: { "content-type": type, "content-length": body.length } },
          (response) => {
            const parts: Buffer[] = [];
            let size = 0;
            response.on("data", (part: Buffer) => {
              size += part.length;
              if (size > MAX_RESPONSE_BYTES) {
                fail(new TranscriptionError("moteur"));
                call.destroy();
              } else parts.push(part);
            });
            response.on("end", () => {
              clearTimeout(timer);
              resolve({ status: response.statusCode ?? 0, raw: Buffer.concat(parts).toString("utf8") });
            });
            response.on("error", () => fail(new TranscriptionError("moteur")));
          },
        );
        call.on("socket", (socket) => socket.once("connect", () => (connected = true)));
        // Jamais joint : le moteur est arrêté, le vocal n'y est pour rien. Coupé en route : ce vocal l'a peut-être fait tomber.
        call.on("error", () => fail(new TranscriptionError(connected ? "moteur" : "indisponible")));
        call.end(body);
      });
      // 503 : le modèle se charge encore. 400 et 500 : le moteur n'a pas pu lire ce son.
      if (status === 503 || status === 404) throw new TranscriptionError("indisponible");
      if (status === 400 || status === 500) throw new TranscriptionError("illisible");
      if (status !== 200) throw new TranscriptionError("moteur");
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        throw new TranscriptionError("moteur");
      }
      const parsed = reply.safeParse(value);
      if (!parsed.success) throw new TranscriptionError("moteur");
      return {
        language: parsed.data.language ?? null,
        segments: parsed.data.segments.map((s) => ({
          text: s.text,
          start: s.start ?? null,
          confidence: s.avg_logprob ?? null,
          silence: s.no_speech_prob ?? null,
          words: (s.words ?? []).map((w) => ({ text: w.word, probability: w.probability })),
        })),
      };
    },
  };
}
