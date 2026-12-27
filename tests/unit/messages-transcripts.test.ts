import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createWhisperTranscriber } from "@/connectors/transcription/whisper";
import { instantOf, passagesOf, sureText, type Segment } from "@/domains/messages/transcript-text";
import { transcriptionService } from "@/lib/env";

/** Communication V7, étape 17B : ce qu'on garde d'une transcription, et le client du moteur local contre un faux serveur. */
const seg = (text: string, more: Partial<Segment> = {}): Segment => ({ text, start: 0, confidence: -0.2, silence: 0.01, ...more });

describe("les passages", () => {
  it("signale les passages douteux et ne les donne pas à lire aux règles", () => {
    const passages = passagesOf([
      seg(" On se voit  à la gare.", { start: 0.4 }),
      seg("À dix heures.", { start: 3.9, confidence: -0.95 }),
      seg("Prends les clés.", { start: null, silence: 0.8 }),
    ]);
    expect(passages).toEqual([
      { text: "On se voit à la gare.", start: 0, unsure: false },
      { text: "À dix heures.", start: 3, unsure: true },
      { text: "Prends les clés.", start: null, unsure: true },
    ]);
    expect(sureText(passages)).toBe("On se voit à la gare.");
  });

  it("retrouve l'instant d'une phrase, même à cheval sur deux passages", () => {
    const passages = passagesOf([
      seg("Salut. Tu peux", { start: 0 }),
      seg(" bruit", { start: 3, confidence: -2 }),
      seg(" venir ? Merci.", { start: 6 }),
    ]);
    expect(sureText(passages)).toBe("Salut. Tu peux venir ? Merci.");
    expect(["Salut.", "Tu peux venir ?", "Merci.", "Absente."].map((s) => instantOf(passages, s))).toEqual([0, 0, 6, null]);
  });

  it("un seul mot faible suffit à rendre un passage incertain, pas une virgule", () => {
    // Valeurs rendues par le vrai modèle, sur une voix de synthèse.
    const words = (list: [string, number][]) => list.map(([text, probability]) => ({ text, probability }));
    const [wrong, right] = passagesOf([
      seg(" On se retrouve samedi à l'auveur.", {
        confidence: -0.3,
        words: words([
          [" l", 0.11],
          ["au", 0.2],
          ["ve", 0.23],
        ]),
      }),
      seg(" Prends les clés, merci.", {
        confidence: -0.09,
        words: words([
          [",", 0.2],
          [" Prends", 0.55],
        ]),
      }),
    ]);
    expect([wrong!.unsure, right!.unsure]).toEqual([true, false]);
  });

  it("recolle un mot coupé entre deux passages, comme le vrai moteur en rend", () => {
    const heard = [
      seg(" On ne se voit plus sam", { start: 0 }),
      seg("edi à 10h, mais plutôt", { start: 3 }),
      seg(" dimanche.", { start: 5 }),
    ];
    expect(passagesOf(heard)).toEqual([
      { text: "On ne se voit plus samedi à 10h, mais plutôt", start: 0, unsure: false },
      { text: "dimanche.", start: 5, unsure: false },
    ]);
    // Une nouvelle phrase sans espace reste à part.
    expect(passagesOf([seg("Voilà."), seg("Bisous.")])).toHaveLength(2);
  });

  it("retire ce que le modèle invente sur un silence, jamais une vraie phrase", () => {
    const invented = ["Sous-titres réalisés par la communauté d'Amara.org", "Sous-titrage ST' 501", "[Musique]", "(rires)", " ... ", "♪♪"];
    expect(passagesOf(invented.map((t) => seg(t)))).toEqual([]);
    const real = ["Merci d'avoir regardé mon dossier hier soir, je t'appelle demain matin.", "Tu as mis les sous-titres ?", "Merci !"];
    expect(passagesOf(real.map((t) => seg(t))).map((p) => p.text)).toEqual(real);
    // Une boucle ne compte qu'une fois.
    expect(passagesOf([seg("Oui."), seg("Oui."), seg("Non."), seg("Oui.")]).map((p) => p.text)).toEqual(["Oui.", "Non.", "Oui."]);
  });
});

describe("le client du moteur", () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));
  const start = async (answer: (body: Buffer) => { status: number; body: string } | "coupe" | "muet") => {
    server = createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on("data", (d: Buffer) => parts.push(d));
      request.on("end", () => {
        const a = answer(Buffer.concat(parts));
        if (a === "coupe") return void request.socket.destroy();
        if (a === "muet") return;
        response.writeHead(a.status, { "content-type": "application/json" });
        response.end(a.body);
      });
    });
    await new Promise<void>((ok) => server!.listen(0, "127.0.0.1", ok));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return createWhisperTranscriber({ url, model: "essai", timeoutMs: 300 });
  };

  it("envoie le son sous un nom neutre et lit la réponse du serveur whisper.cpp", async () => {
    let seen = "";
    const engine = await start((body) => {
      seen = body.toString("latin1");
      return {
        status: 200,
        body: JSON.stringify({
          task: "transcribe",
          language: "french",
          duration: 4.1,
          text: "Bonjour.",
          segments: [
            {
              id: 0,
              text: " Bonjour.",
              start: 0,
              end: 1.5,
              tokens: [1],
              words: [{ word: " Bonjour", start: 0, end: 1, t_dtw: -1, probability: 0.9 }],
              avg_logprob: -0.3,
              no_speech_prob: 0.02,
            },
          ],
        }),
      };
    });
    expect(await engine.transcribe(Buffer.from("OggS-fictif"))).toEqual({
      language: "french",
      segments: [{ text: " Bonjour.", start: 0, confidence: -0.3, silence: 0.02, words: [{ text: " Bonjour", probability: 0.9 }] }],
    });
    expect(seen).toContain('name="file"; filename="vocal"');
    expect(seen).toContain("OggS-fictif");
    expect(seen).toMatch(/name="language"\r\n\r\nauto/);
  });

  it("distingue un son illisible, une panne du moteur et un moteur absent", async () => {
    const code = async (answer: Parameters<typeof start>[0]) => {
      const engine = await start(answer);
      const error = await engine.transcribe(Buffer.from("x")).catch((e: { code: string }) => e.code);
      await new Promise<void>((done) => {
        server!.closeAllConnections();
        server!.close(() => done());
      });
      server = undefined;
      return error;
    };
    expect(await code(() => ({ status: 500, body: '{"error":"FFmpeg conversion failed."}' }))).toBe("illisible");
    expect(await code(() => ({ status: 503, body: '{"status":"loading model"}' }))).toBe("indisponible");
    expect(await code(() => ({ status: 200, body: "pas du json" }))).toBe("moteur");
    expect(await code(() => ({ status: 200, body: '{"text":"sans passages"}' }))).toBe("moteur");
    expect(await code(() => "coupe")).toBe("moteur");
    expect(await code(() => "muet")).toBe("delai");
    const nobody = createWhisperTranscriber({ url: "http://127.0.0.1:1", model: "essai" });
    await expect(nobody.transcribe(Buffer.from("x"))).rejects.toMatchObject({ code: "indisponible" });
  });
});

it("le réglage ne peut désigner qu'un moteur local", () => {
  expect(transcriptionService({})).toBeUndefined();
  expect(transcriptionService({ SYLAS_TRANSCRIPTION_URL: "http://transcription:8080/" })).toEqual({
    url: "http://transcription:8080",
    model: "large-v3-turbo-q5_0",
  });
  for (const url of [
    "https://api.example.test/v1",
    "http://example.test",
    "http://10.0.0.8:8080",
    "transcription:8080",
    "http://a:b@transcription:8080",
  ])
    expect(() => transcriptionService({ SYLAS_TRANSCRIPTION_URL: url }), url).toThrow(/moteur local/);
});
