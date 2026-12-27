import { afterAll, beforeAll, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { receiveThreads } from "@/domains/messages/bridge";
import { threadDecisions } from "@/domains/engagements/decisions";
import { catchUp } from "@/domains/messages/catch-up";
import { buildRecap } from "@/domains/messages/recap";
import { purgeMedia, threadGallery } from "@/domains/messages/medias";
import { relayBatchInput } from "@/domains/messages/threads";
import { transcribePending, transcriptOverview, TranscriptionError, voiceStates, type Transcriber } from "@/domains/messages/transcripts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 17B : le texte des vocaux déjà demandés, contre une vraie base et un faux moteur. */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
const owner = { kind: "owner" } as const;
const mac = { kind: "token", scope: "messages", tokenId: "00000000-0000-4000-8000-000000000001" } as const;
const options = { keyring: () => keys };
const ogg = (label: string) => Buffer.from(`OggS ${label}`);

const receive = (minute: number, deleted = false, media: object[] = [{ type: "audio", voice: true, duration: 12 }]) =>
  receiveThreads(
    db.pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-v",
      backfill: false,
      chats: [{ id: "!fil:v", type: "single", title: "Lou Fictive" }],
      items: [
        {
          chat: "!fil:v",
          id: `v${minute}`,
          outgoing: false,
          sender: "Lou Fictive",
          timestamp: new Date(Date.UTC(2026, 0, 2, 9, minute)).toISOString(),
          sortKey: String(1000 + minute),
          text: "",
          kind: "media",
          media,
          deleted,
        },
      ],
    }),
    "owner",
  );
const entry = async (minute: number) =>
  (await db.pool.query<{ id: string }>(`SELECT id FROM message_entries WHERE sort_key = $1`, [String(1000 + minute).padStart(40, "0")]))
    .rows[0]!.id;
const bring = async (minute: number, bytes = ogg(`vocal ${minute}`)) => {
  const { file } = await runAction(db.pool, owner, "messages.media.request", { entryId: await entry(minute), index: 0 }, {}, options);
  await runAction(db.pool, mac, "messages.media.store", { id: file.id, bytes }, {}, options);
};
const voice = async (minute: number, engine = true) => {
  const id = await entry(minute);
  return (await voiceStates(db.pool, keys, [id], engine)).get(id)?.[0] ?? null;
};
/** Rend chaque son à son texte ; note ce que le moteur a reçu. */
const engine = (answer: (heard: string) => string[] | TranscriptionError, seen: string[] = []): Transcriber => ({
  model: "essai",
  async transcribe(bytes) {
    seen.push(bytes.toString());
    const a = answer(bytes.toString());
    if (a instanceof Error) throw a;
    return { language: "french", segments: a.map((text, i) => ({ text, start: i * 5, confidence: -0.2, silence: 0 })) };
  },
});
const run = (e: Transcriber) => transcribePending(db.pool, keys, e, "system");

beforeAll(async () => {
  db = await createTestDatabase("messages_transcripts");
  for (const minute of [1, 2, 3, 4, 5, 6]) await receive(minute);
  await receive(7, false, [{ type: "audio", voice: true, duration: 3600 }]);
});
afterAll(async () => {
  await db?.drop();
});

it("un vocal jamais demandé n'est ni demandé ni écouté", async () => {
  const seen: string[] = [];
  expect(await run(engine(() => ["Rien"], seen))).toBe(0);
  expect(seen).toEqual([]);
  expect((await db.pool.query(`SELECT 1 FROM message_media_files`)).rowCount).toBe(0);
  expect(await voice(1)).toBeNull();
});

it("un vocal apporté est écouté une fois ; son texte est chiffré et l'événement ne le dit pas", async () => {
  await bring(1);
  expect(await voice(1, false)).toMatchObject({ state: "absent" });
  expect(await voice(1)).toMatchObject({ state: "attente", hasFile: true });
  const alerts = async () => (await db.pool.query(`SELECT 1 FROM notifications`)).rowCount;
  const before = await alerts();
  const seen: string[] = [];
  const e = engine(() => ["Rendez-vous à la gare fictive.", "À onze heures."], seen);
  expect(await run(e)).toBe(1);
  expect(await run(e)).toBe(0);
  expect(seen).toEqual(["OggS vocal 1"]);
  expect(await voice(1)).toMatchObject({
    state: "pret",
    language: "french",
    model: "essai",
    passages: [
      { text: "Rendez-vous à la gare fictive.", start: 0, unsure: false },
      { text: "À onze heures.", start: 5, unsure: false },
    ],
  });
  const raw = JSON.stringify((await db.pool.query(`SELECT * FROM message_transcripts`)).rows);
  const events = JSON.stringify((await db.pool.query(`SELECT type, payload FROM events WHERE type LIKE 'messages.%'`)).rows);
  expect(raw).not.toContain("gare");
  expect(events).toContain('"messages.transcript_changed"');
  expect(events).not.toContain("gare");
  // Aucune seconde notification de réception.
  expect(await alerts()).toBe(before);
});

it("un moteur arrêté rend sa place au vocal ; une panne compte, et s'arrête après trois essais", async () => {
  await bring(2);
  await expect(run(engine(() => new TranscriptionError("indisponible")))).rejects.toThrow(TranscriptionError);
  expect((await db.pool.query(`SELECT 1 FROM message_transcripts WHERE entry_id = $1`, [await entry(2)])).rowCount).toBe(0);
  const seen: string[] = [];
  const broken = engine(() => new TranscriptionError("moteur"), seen);
  for (let i = 0; i < 5; i++) {
    await run(broken);
    // Pas tout de suite : dix minutes entre deux essais.
    await run(broken);
    await db.pool.query(`UPDATE message_transcripts SET updated_at = now() - interval '1 hour' WHERE status = 'failed'`);
  }
  expect(seen).toHaveLength(3);
  expect(await voice(2)).toMatchObject({ state: "echec", error: "moteur", hasFile: true });
  await runAction(db.pool, owner, "messages.transcript.retry", { entryId: await entry(2), index: 0 }, {}, options);
  expect(await voice(2)).toMatchObject({ state: "attente" });
  expect(await run(engine(() => ["Enfin."]))).toBe(1);
  expect(await voice(2)).toMatchObject({ state: "pret" });
  // Ni une IA, ni le jeton du Mac ne relancent une transcription.
  for (const who of [mac, { kind: "agent", agentId: "assistant" } as const])
    await expect(
      runAction(db.pool, who, "messages.transcript.retry", { entryId: await entry(2), index: 0 }, {}, options),
    ).rejects.toThrow();
});

it("un worker arrêté en route laisse un essai qui se reprend plus tard", async () => {
  await bring(3);
  await db.pool.query(`INSERT INTO message_transcripts (entry_id, media_index, status) VALUES ($1, 0, 'running')`, [await entry(3)]);
  const e = engine(() => ["Repris."]);
  expect(await run(e)).toBe(0);
  await db.pool.query(`UPDATE message_transcripts SET updated_at = now() - interval '1 hour' WHERE status = 'running'`);
  expect(await run(e)).toBe(1);
  expect(await voice(3)).toMatchObject({ state: "pret" });
});

it("un silence, un son illisible et un son trop long se disent sans se répéter", async () => {
  await bring(4);
  await bring(5);
  await bring(7);
  const seen: string[] = [];
  const e = engine(
    (heard) => (heard.endsWith("4") ? ["Sous-titres réalisés par la communauté d'Amara.org"] : new TranscriptionError("illisible")),
    seen,
  );
  expect(await run(e)).toBe(3);
  await db.pool.query(`UPDATE message_transcripts SET updated_at = now() - interval '1 hour'`);
  expect(await run(e)).toBe(0);
  expect(seen.sort()).toEqual(["OggS vocal 4", "OggS vocal 5"]);
  expect(await voice(4)).toMatchObject({ state: "vide", passages: [] });
  expect(await voice(5)).toMatchObject({ state: "echec", error: "illisible" });
  expect(await voice(7)).toMatchObject({ state: "echec", error: "trop_long" });
  expect(await transcriptOverview(db.pool)).toEqual({ ready: 3, empty: 1, failed: 2, waiting: 0 });
});

it("une conversation privée n'est pas écoutée, même si elle le devient pendant l'écoute", async () => {
  await bring(6);
  const setPrivate = (value: boolean) => db.pool.query(`UPDATE message_threads SET private_mode = $1`, [value]);
  await setPrivate(true);
  const seen: string[] = [];
  expect(await run(engine(() => ["Secret fictif"], seen))).toBe(0);
  expect(seen).toEqual([]);
  expect(await voice(6)).toMatchObject({ state: "prive" });
  await setPrivate(false);
  await run({
    model: "essai",
    async transcribe() {
      await setPrivate(true);
      return { language: "french", segments: [{ text: "Secret fictif", start: 0, confidence: 0, silence: 0 }] };
    },
  });
  expect((await db.pool.query(`SELECT 1 FROM message_transcripts WHERE entry_id = $1`, [await entry(6)])).rowCount).toBe(0);
  await setPrivate(false);
});

it("« Rattraper », le résumé et les décisions lisent un vocal, jamais ses passages incertains", async () => {
  await receive(8);
  await receive(9);
  await receive(10);
  await bring(8);
  await bring(9);
  const now = new Date("2026-01-02T09:30:00Z");
  const thread = (await db.pool.query<{ id: string }>(`SELECT id FROM message_threads`)).rows[0]!.id;
  const after = String(1007).padStart(40, "0");
  const read = () => catchUp(db.pool, keys, thread, { since: "lecture", after }, now);
  expect(await read()).toMatchObject({ voices: 3, unsureVoices: 0, spoken: {} });
  await run({
    model: "essai",
    async transcribe(bytes) {
      const sure = bytes.toString().endsWith("8");
      return {
        language: "french",
        segments: [
          { text: "Salut, c'est moi.", start: 0, confidence: sure ? -0.1 : -2, silence: 0 },
          { text: "Tu peux apporter les gourdes ?", start: 4.2, confidence: sure ? -0.1 : -2, silence: 0 },
          { text: "C'est décidé : on part en train.", start: 9, confidence: sure ? -0.1 : -2, silence: 0 },
        ],
      };
    },
  });
  const report = await read();
  const id = await entry(8);
  expect(report).toMatchObject({ voices: 1, unsureVoices: 1 });
  expect(report.points.demands.map((d) => d.text)).toEqual(["Tu peux apporter les gourdes ?"]);
  expect(report.points.decisions.map((d) => d.entryId)).toEqual([id]);
  expect(report.spoken[`${id}/Tu peux apporter les gourdes ?`]).toEqual({ duration: 12, at: 4 });
  expect((await threadDecisions(db.pool, keys, thread, now)).decisions.map((d) => [d.entryId, d.text])).toEqual([
    [id, "C'est décidé : on part en train."],
  ]);
  // Pour le résumé, une nouveauté est arrivée peu après son envoi.
  await db.pool.query(`UPDATE message_entries SET received_at = sent_at + interval '1 minute'`);
  const card = (await buildRecap(db.pool, keys, { period: "24h", now })).cards[0]!;
  const by = async (minute: number) => {
    const target = await entry(minute);
    return card.excerpts.find((x) => x.entryId === target)!;
  };
  expect(await by(8)).toMatchObject({ voice: "lu", text: expect.stringContaining("gourdes") });
  expect(await by(9)).toMatchObject({ voice: "non-lu", text: "" });
  expect(await by(10)).toMatchObject({ voice: "non-lu", text: "" });
});

it("le texte reste quand le son est effacé, se retrouve dans la galerie, et part avec le message", async () => {
  await db.pool.query(`UPDATE message_media_files SET received_at = now() - interval '8 days'`);
  await purgeMedia(db.pool);
  expect(await voice(1)).toMatchObject({ state: "pret", hasFile: false });
  await expect(runAction(db.pool, owner, "messages.transcript.retry", { entryId: await entry(4), index: 0 }, {}, options)).rejects.toThrow(
    /n'est plus dans SYLAS/,
  );
  const thread = (await db.pool.query<{ id: string }>(`SELECT id FROM message_threads`)).rows[0]!.id;
  const found = async (q: string) => (await threadGallery(db.pool, keys, thread, { tab: "vocaux", q })).items.map((i) => i.entryId);
  expect(await found("GARE FICTIVE")).toEqual([await entry(1)]);
  expect(await found("aéroport")).toEqual([]);
  await receive(1, true);
  expect(await voice(1)).toBeNull();
  expect((await db.pool.query(`SELECT 1 FROM message_transcripts WHERE entry_id = $1`, [await entry(1)])).rowCount).toBe(0);
});
