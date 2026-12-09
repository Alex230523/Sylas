import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createLogger } from "@/lib/logger";
import { listNotifications } from "@/lib/notifications/notifications";
import { addDays, localDate } from "@/lib/time";
import { awayMode, movieEvening } from "@/automations/home-reminders";
import { trophySweep } from "@/automations/memory-reminders";
import { connectHomeAssistant, homeAssistantStatus, runHomeService } from "@/connectors/home-accounts";
import { homeAssistant } from "@/connectors/home-assistant";
import { cancelAwayAndReplies } from "@/connectors/home-away";
import { saveOAuthApp } from "@/connectors/oauth";
import { runConnectorSync } from "@/connectors/runner";
import { getConnector, saveConnector } from "@/connectors/store";
import { acceptProposal, listProposals } from "@/domains/assistant/proposals";
import { createLifeGoal, listLifeGoals } from "@/domains/halloffame/goals";
import { yearStats } from "@/domains/halloffame/recap";
import { listTrophies } from "@/domains/halloffame/trophies";
import { getAwayPlan } from "@/domains/home/away";
import { getEntity, getHomeSettings, homeSummary, listEntities, updateHomeSettings } from "@/domains/home/entities";
import {
  filmsFinishedBetween,
  forgetWatch,
  ingestPlayback,
  listHistory,
  listProfiles,
  listResume,
  mediaStats,
  updateMediaSettings,
} from "@/domains/streameo/watch";
import { createTrip } from "@/domains/travel/trips";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_HA_TOKEN, FakeHomeAssistant } from "../support/fake-home-assistant";

/**
 * Lot 9 (ADR 0035) contre une vraie base, un faux Home Assistant et de
 * fausses API Gmail et Outlook : branchement, copie de la maison, gestes
 * permis et refusés, réglages ; Streameo (contrat v1 : doublons, ordre,
 * reprise, historique, trophées, récap) ; règles « Soirée Streameo » et
 * « Mode absence » (proposition, validation, réponses, scènes, annulation).
 * Données fictives.
 */
let db: TestDatabase;
let ha: FakeHomeAssistant;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const today = localDate();
const year = Number(today.slice(0, 4));

beforeAll(async () => {
  db = await createTestDatabase("maison_streameo");
  ha = await new FakeHomeAssistant().start();
});

afterAll(async () => {
  await ha?.stop();
  await db?.drop();
});

const connect = () => connectHomeAssistant(db.pool, keyring, { baseUrl: ha.url, token: FAKE_HA_TOKEN }, "owner");

describe("Home Assistant", () => {
  it("essaie le jeton avant de le garder, puis lit la maison (sans personnes, traqueurs ni caméras)", async () => {
    await expect(
      connectHomeAssistant(db.pool, keyring, { baseUrl: ha.url, token: "mauvais-jeton-de-test-0000000" }, "owner"),
    ).rejects.toThrow(/refuse ce jeton/);
    expect(await getConnector(db.pool, "home-assistant")).toBeUndefined();
    ha.down = true;
    await expect(connect()).rejects.toThrow(/ne répond pas/);
    ha.down = false;

    expect(await connect()).toEqual({ version: "2026.11.3", entities: 15 });
    expect(await homeAssistantStatus(db.pool)).toMatchObject({ connected: true, enabled: true, version: "2026.11.3" });
    const ids = (await listEntities(db.pool)).map((e) => e.entityId);
    expect(ids).not.toContain("person.alex");
    expect(ids).not.toContain("camera.entree");
    expect(ids).not.toContain("sensor.uptime");
    expect(await getEntity(db.pool, "light.salon")).toMatchObject({ name: "Lampe du salon", area: "Salon", state: "off" });
    expect(await homeSummary(db.pool)).toMatchObject({ lightsOn: 1, openings: 1 });
    // Le jeton est chiffré en base.
    const raw = await db.pool.query<{ secrets_encrypted: string }>(`SELECT secrets_encrypted FROM connectors WHERE id = 'home-assistant'`);
    expect(raw.rows[0]!.secrets_encrypted).not.toContain(FAKE_HA_TOKEN);
  });

  it("pilote ce qui est permis, refuse serrure, alarme, garage et paramètres hors bornes", async () => {
    await runHomeService(db.pool, keyring, { entityId: "light.salon", service: "turn_on", data: { brightness_pct: 40 } }, "owner", "alex");
    expect(ha.calls.at(-1)).toEqual({ domain: "light", service: "turn_on", body: { brightness_pct: 40, entity_id: "light.salon" } });
    expect(await getEntity(db.pool, "light.salon")).toMatchObject({ state: "on", attributes: { brightnessPct: 40 } });
    await runHomeService(
      db.pool,
      keyring,
      { entityId: "climate.salon", service: "set_temperature", data: { temperature: 21.5 } },
      "owner",
      "alex",
    );
    expect((await getEntity(db.pool, "climate.salon"))!.attributes.targetTemperature).toBe(21.5);

    const before = ha.calls.length;
    await expect(runHomeService(db.pool, keyring, { entityId: "lock.porte_entree", service: "unlock" }, "owner", "alex")).rejects.toThrow(
      /serrures/,
    );
    await expect(
      runHomeService(db.pool, keyring, { entityId: "alarm_control_panel.maison", service: "turn_off" }, "owner", "alex"),
    ).rejects.toThrow(/alarme/);
    await expect(runHomeService(db.pool, keyring, { entityId: "cover.garage", service: "open_cover" }, "owner", "alex")).rejects.toThrow(
      /garage/,
    );
    await expect(
      runHomeService(db.pool, keyring, { entityId: "light.salon", service: "turn_on", data: { brightness_pct: 250 } }, "owner", "alex"),
    ).rejects.toThrow(/paramètres/);
    await expect(runHomeService(db.pool, keyring, { entityId: "light.inconnue", service: "turn_on" }, "owner", "alex")).rejects.toThrow(
      /inconnu/,
    );
    expect(ha.calls.length).toBe(before);

    const actions = await listEvents(db.pool, { type: "home.action" });
    expect(actions.map((e) => e.payload)).toContainEqual({ domain: "light", service: "turn_on", source: "alex" });
    expect(JSON.stringify(actions.map((e) => e.payload))).not.toMatch(/salon|Lampe/i);
  });

  it("la synchronisation du worker remplace la copie (un appareil disparu disparaît)", async () => {
    ha.states = ha.states.filter((s) => s.entity_id !== "switch.cafetiere");
    const outcome = await runConnectorSync(
      db.pool,
      keyring,
      (await getConnector(db.pool, "home-assistant"))!,
      homeAssistant,
      logger,
      "manual",
    );
    expect(outcome.status).toBe("ok");
    expect(await getEntity(db.pool, "switch.cafetiere")).toBeNull();
    expect((await listEvents(db.pool, { type: "home.synced", limit: 1 }))[0]!.payload).toEqual({ entities: 14, removed: 1 });
  });

  it("n'accepte que des scènes et des boîtes connues dans les réglages", async () => {
    await expect(updateHomeSettings(db.pool, { movieScene: "scene.inconnue" }, "owner")).rejects.toThrow(/scène inconnue/);
    await expect(updateHomeSettings(db.pool, { awayMailboxes: ["gmail-inconnu"] }, "owner")).rejects.toThrow(/boîte mail inconnue/);
    await expect(updateHomeSettings(db.pool, { movieScene: "light.salon" }, "owner")).rejects.toThrow();
    const saved = await updateHomeSettings(
      db.pool,
      { movieScene: "scene.soiree_film", awayScene: "scene.absence", backScene: "scene.retour" },
      "owner",
    );
    expect(saved).toMatchObject({
      movieScene: "scene.soiree_film",
      awayScene: "scene.absence",
      backScene: "scene.retour",
      movieEndScene: null,
    });
  });
});

describe("Streameo", () => {
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
  const event = (
    id: string,
    type: string,
    minutesAgo: number,
    media: Record<string, unknown>,
    position = 0,
    profile = { id: "p-alex", name: "Alex" },
  ) => ({
    id,
    type,
    at: at(minutesAgo),
    profile,
    media,
    positionSeconds: position,
  });
  const film = {
    id: "film-1",
    kind: "movie",
    title: "Film fictif",
    durationSeconds: 6000,
    year: 2024,
    url: "https://streameo.example.test/v/film-1",
  };

  it("reçoit les lectures sans doublon, dans l'ordre, et en tire la reprise", async () => {
    await updateMediaSettings(db.pool, { baseUrl: "https://streameo.example.test" }, "owner");
    const first = await ingestPlayback(
      db.pool,
      { events: [event("e2", "progress", 5, film, 1500), event("e1", "started", 30, film, 0), event("e3", "paused", 4, film, 1560)] },
      "connector:streameo",
    );
    expect(first).toEqual({ ok: true, accepted: 3, duplicates: 0 });
    expect(await ingestPlayback(db.pool, { events: [event("e3", "paused", 4, film, 1560)] }, "connector:streameo")).toEqual({
      ok: true,
      accepted: 0,
      duplicates: 1,
    });
    // Un événement plus ancien ne fait pas reculer la lecture.
    await ingestPlayback(db.pool, { events: [event("e0", "progress", 40, film, 60)] }, "connector:streameo");
    const resume = await listResume(db.pool);
    expect(resume.map((w) => [w.title, w.positionSeconds, w.url])).toEqual([
      ["Film fictif", 1560, "https://streameo.example.test/v/film-1"],
    ]);
    expect(await listProfiles(db.pool)).toMatchObject([{ id: "p-alex", name: "Alex" }]);
    // Un lien qui sort de Streameo n'est pas gardé.
    await ingestPlayback(
      db.pool,
      { events: [event("e4", "started", 2, { id: "film-2", kind: "movie", title: "Autre film", url: "https://ailleurs.example.test/x" })] },
      "connector:streameo",
    );
    expect((await db.pool.query(`SELECT url FROM media_watch WHERE media_id = 'film-2'`)).rows[0]).toEqual({ url: null });
    expect(
      await ingestPlayback(db.pool, { events: [{ ...event("e5", "rewind", 1, film) }] }, "connector:streameo").catch((e) => e.message),
    ).toMatch(/hors contrat Streameo \(events\.0\.type/);
  });

  it("un film fini va dans l'historique, compte pour le récap, l'objectif « films » et, au 10e, un trophée", async () => {
    await ingestPlayback(db.pool, { events: [event("f1", "finished", 1, film, 5990)] }, "connector:streameo");
    expect(await listResume(db.pool)).toEqual([]);
    expect((await listHistory(db.pool)).map((h) => h.title)).toEqual(["Film fictif"]);
    const finished = (await listEvents(db.pool, { type: "media.playback_finished" }))[0]!;
    expect(finished.payload).toEqual({ kind: "movie", firstTime: true });
    expect(JSON.stringify((await listEvents(db.pool, { type: "media.playback_started" })).map((e) => e.payload))).not.toMatch(/Film/);

    // Revu : deux lignes d'historique, mais un seul film différent.
    await ingestPlayback(
      db.pool,
      { events: [event("f1b", "started", 1, film), event("f1c", "finished", 0, film, 6000)] },
      "connector:streameo",
    );
    expect((await listHistory(db.pool)).length).toBe(2);
    expect(await filmsFinishedBetween(db.pool, `${year}-01-01`, `${year}-12-31`)).toBe(1);

    for (let i = 2; i <= 10; i++) {
      const m = { id: `film-x${i}`, kind: "movie", title: `Film fictif ${i}`, durationSeconds: 5400 };
      await ingestPlayback(db.pool, { events: [event(`fx${i}`, "finished", 0, m, 5400)] }, "connector:streameo");
    }
    await ingestPlayback(
      db.pool,
      {
        events: [
          event(
            "ep1",
            "finished",
            0,
            { id: "ep-1", kind: "episode", title: "Le départ", seriesTitle: "Série fictive", season: 1, episode: 1, durationSeconds: 2700 },
            2700,
            {
              id: "p-invite",
              name: "Invité",
            },
          ),
        ],
      },
      "connector:streameo",
    );
    expect(await mediaStats(db.pool, year)).toMatchObject({ filmsThisYear: 10, episodesThisYear: 1, profiles: 2 });
    expect((await yearStats(db.pool, year, today)).filmsWatched).toBe(10);
    await createLifeGoal(db.pool, { title: "Dix films fictifs", year, metric: "films", target: 10 }, "owner");
    expect((await listLifeGoals(db.pool, { year }, today)).find((g) => g.title === "Dix films fictifs")).toMatchObject({ value: 10 });

    const sweep = await trophySweep(db.pool, "automation:trophees-automatiques", today, false);
    expect(sweep.awarded).toContain("Cinéphile : 10 films sur Streameo");
    expect((await listTrophies(db.pool, {})).filter((t) => t.title.startsWith("Cinéphile"))).toHaveLength(1);
    expect((await trophySweep(db.pool, "automation:trophees-automatiques", today, false)).awarded).not.toContain(
      "Cinéphile : 10 films sur Streameo",
    );
  });

  it("« Oublier » retire une lecture de la reprise et de l'historique", async () => {
    const episode = (await listHistory(db.pool, { profileId: "p-invite" }))[0]!;
    await forgetWatch(db.pool, episode.id, "owner");
    expect(await listHistory(db.pool, { profileId: "p-invite" })).toEqual([]);
  });
});

describe("Soirée Streameo", () => {
  const film = { id: "film-soir", kind: "movie", title: "Film du soir", durationSeconds: 6000 };
  beforeEach(async () => {
    await db.pool.query(`UPDATE home_settings SET movie_scene_at = NULL, movie_end_scene_at = NULL`);
  });

  it("le soir, un film lancé pose la scène une fois ; la fin pose la scène de fin ; le jour, rien", async () => {
    await updateHomeSettings(db.pool, { movieScene: "scene.soiree_film", movieEndScene: "scene.retour" }, "owner");
    await ingestPlayback(
      db.pool,
      { events: [{ id: "s1", type: "started", at: new Date().toISOString(), profile: { id: "p-alex", name: "Alex" }, media: film }] },
      "connector:streameo",
    );

    expect(await movieEvening(db.pool, keyring, "automation:soiree-streameo", new Date(), false, { evening: () => false })).toEqual({
      applied: [],
      skipped: null,
    });
    const calls = ha.calls.length;
    expect(await movieEvening(db.pool, keyring, "automation:soiree-streameo", new Date(), false, { evening: () => true })).toEqual({
      applied: ["start"],
      skipped: null,
    });
    expect(ha.calls.slice(calls)).toEqual([{ domain: "scene", service: "turn_on", body: { entity_id: "scene.soiree_film" } }]);
    // Repassage (pause puis reprise) : pas deux fois la même scène.
    expect(
      (await movieEvening(db.pool, keyring, "automation:soiree-streameo", new Date(), false, { evening: () => true })).applied,
    ).toEqual([]);

    await ingestPlayback(
      db.pool,
      {
        events: [
          {
            id: "s2",
            type: "finished",
            at: new Date(Date.now() + 1000).toISOString(),
            profile: { id: "p-alex", name: "Alex" },
            media: film,
            positionSeconds: 6000,
          },
        ],
      },
      "connector:streameo",
    );
    expect(
      (await movieEvening(db.pool, keyring, "automation:soiree-streameo", new Date(Date.now() + 2000), false, { evening: () => true }))
        .applied,
    ).toEqual(["end"]);
    expect(ha.calls.at(-1)!.body).toEqual({ entity_id: "scene.retour" });
  });

  it("sans scène choisie, la règle ne fait rien", async () => {
    await updateHomeSettings(db.pool, { movieScene: null, movieEndScene: null }, "owner");
    expect(await movieEvening(db.pool, keyring, "automation:soiree-streameo", new Date(), false)).toMatchObject({
      skipped: expect.stringMatching(/aucune scène/),
    });
  });
});

describe("Mode absence", () => {
  const vacation: { url: string; body: Record<string, unknown> }[] = [];
  const mailFetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/token"))
      return new Response(JSON.stringify({ access_token: "acces-de-test-1234", expires_in: 3600 }), { status: 200 });
    if (u.endsWith("/settings/vacation")) {
      vacation.push({ url: u, body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
      return new Response(JSON.stringify({ enableAutoReply: true }), { status: 200 });
    }
    if (u.endsWith("/me/mailboxSettings")) return new Response(JSON.stringify({ error: { code: "ErrorAccessDenied" } }), { status: 403 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  const mail = {
    fetch: mailFetch,
    gmailBaseUrl: "https://gmail.example.test/gmail/v1/users/me",
    graphBaseUrl: "https://graph.example.test/v1.0",
    endpoints: {
      google: { authorizeUrl: "https://accounts.example.test/auth", tokenUrl: "https://accounts.example.test/token" },
      microsoft: { authorizeUrl: "https://login.example.test/auth", tokenUrl: "https://login.example.test/token" },
    },
  };
  const deps = { mail, evening: () => true };
  let tripId: string;

  beforeAll(async () => {
    await saveOAuthApp(
      db.pool,
      keyring,
      { provider: "google", clientId: "client-google-test", clientSecret: "secret-google-test" },
      "owner",
    );
    await saveOAuthApp(
      db.pool,
      keyring,
      { provider: "microsoft", clientId: "client-microsoft-test", clientSecret: "secret-microsoft-test" },
      "owner",
    );
    const secrets = (scope: string) => ({
      refreshToken: "rafraichissement-de-test",
      accessToken: "acces-de-test-1234",
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      grantedScope: scope,
    });
    await saveConnector(db.pool, keyring, {
      id: "gmail-perso",
      kind: "gmail",
      label: "Gmail perso",
      config: {},
      secrets: secrets("https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.settings.basic"),
    });
    await saveConnector(db.pool, keyring, {
      id: "outlook-perso",
      kind: "outlook-graph",
      label: "Outlook perso",
      config: {},
      secrets: secrets("https://graph.microsoft.com/Mail.ReadWrite"),
    });
    await db.pool.query(`UPDATE connectors SET enabled = true WHERE id IN ('gmail-perso', 'outlook-perso')`);
    await updateHomeSettings(
      db.pool,
      {
        awayScene: "scene.absence",
        backScene: "scene.retour",
        awayMailboxes: ["gmail-perso", "outlook-perso"],
        awayMessage: "Absent jusqu'au {retour}.",
      },
      "owner",
    );
    tripId = await createTrip(db.pool, { title: "Voyage fictif à Porto", startsOn: addDays(today, 2), endsOn: addDays(today, 6) }, "owner");
    // Un voyage lointain n'est pas encore proposé.
    await createTrip(db.pool, { title: "Voyage fictif lointain", startsOn: addDays(today, 40), endsOn: addDays(today, 45) }, "owner");
  });

  it("propose une fois, puis exécute le plan validé étape par étape", async () => {
    const proposed = await awayMode(db.pool, keyring, "automation:mode-absence", today, false, deps);
    expect(proposed.proposed).toEqual(["Voyage fictif à Porto"]);
    expect((await awayMode(db.pool, keyring, "automation:mode-absence", today, false, deps)).proposed).toEqual([]);
    const proposal = (await listProposals(db.pool, { status: "proposed" })).find((p) => p.kind === "set_away_mode")!;
    expect(proposal.summary).toMatch(
      /^Mode absence pour « Voyage fictif à Porto » du .* : scène « Absence » au départ ; « Retour » le jour du retour ; réponse automatique sur Gmail perso, Outlook perso$/,
    );
    expect(proposal.payload.message).toMatch(/^Absent jusqu'au \S+ \d+ \S+\.$/);
    // Rien n'est fait avant la validation.
    expect(vacation).toEqual([]);

    await acceptProposal(db.pool, proposal.id, "owner", {}, keyring);
    expect(await getAwayPlan(db.pool, tripId)).toMatchObject({ repliesSet: [], awayAppliedAt: null });

    const calls = ha.calls.length;
    const run = await awayMode(db.pool, keyring, "automation:mode-absence", today, false, deps);
    expect(run).toMatchObject({ replies: 1, scenes: 0 });
    // Gmail : programmée du premier au dernier jour. Outlook (portée absente) : refusée et signalée.
    expect(vacation[0]!.body).toMatchObject({ enableAutoReply: true, responseSubject: "Absent en ce moment", restrictToContacts: false });
    expect(Number(vacation[0]!.body.endTime)).toBeGreaterThan(Number(vacation[0]!.body.startTime));
    expect(run.failures[0]).toMatch(/Outlook perso n'autorise pas encore la réponse automatique/);
    expect((await listNotifications(db.pool, { limit: 5 })).some((n) => n.title === "Réponse automatique non posée")).toBe(true);
    expect(ha.calls.length).toBe(calls);

    // Premier jour : la scène d'absence, une seule fois ; Gmail n'est pas reposée.
    const start = await awayMode(db.pool, keyring, "automation:mode-absence", addDays(today, 2), false, deps);
    expect(start.scenes).toBe(1);
    expect(ha.calls.at(-1)).toEqual({ domain: "scene", service: "turn_on", body: { entity_id: "scene.absence" } });
    expect((await awayMode(db.pool, keyring, "automation:mode-absence", addDays(today, 3), false, deps)).scenes).toBe(0);
    expect(vacation).toHaveLength(1);

    // Dernier jour : la scène du retour.
    expect((await awayMode(db.pool, keyring, "automation:mode-absence", addDays(today, 6), false, deps)).scenes).toBe(1);
    expect(ha.calls.at(-1)!.body).toEqual({ entity_id: "scene.retour" });
    expect(await getAwayPlan(db.pool, tripId)).toMatchObject({ repliesSet: ["gmail-perso"] });
    expect((await listEvents(db.pool, { type: "home.away_scene_applied" })).map((e) => e.payload.step).sort()).toEqual(["away", "back"]);
  });

  it("« Annuler » coupe la réponse automatique posée et dit ce qui reste à faire", async () => {
    const result = await cancelAwayAndReplies(db.pool, keyring, tripId, "owner", mail);
    expect(result).toEqual({ cleared: 1, failed: [] });
    expect(vacation.at(-1)!.body).toEqual({ enableAutoReply: false });
    expect((await getAwayPlan(db.pool, tripId))!.cancelledAt).not.toBeNull();
    await expect(cancelAwayAndReplies(db.pool, keyring, tripId, "owner", mail)).rejects.toThrow(/aucun mode absence/);
    // Plan annulé (dates changées…) : SYLAS repropose au passage suivant.
    expect((await awayMode(db.pool, keyring, "automation:mode-absence", today, false, deps)).proposed).toEqual(["Voyage fictif à Porto"]);
    expect((await getHomeSettings(db.pool)).awayMailboxes).toEqual(["gmail-perso", "outlook-perso"]);
  });
});
