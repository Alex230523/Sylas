import { FakeAnthropic } from "./fake-anthropic";
import { FakeContractApp } from "./fake-app";
import { FakeWeather } from "./fake-weather";
import { FakeActualServer } from "./fake-actual";
import { FakeOpenLibrary } from "./fake-openlibrary";
import { FakeIRail } from "./fake-irail";
import { FakeSlack } from "./fake-slack";
import { FakeGarmin } from "./fake-garmin";
import { FakeGoogleRoutes } from "./fake-google-routes";
import {
  E2E_ACTUAL_BUDGETS,
  E2E_FAKE_ACTUAL_URL,
  E2E_FAKE_AI_URL,
  E2E_FAKE_APP_URL,
  E2E_FAKE_GARMIN_URL,
  E2E_FAKE_GOOGLE_ROUTES_URL,
  E2E_FAKE_IRAIL_URL,
  E2E_FAKE_OPENLIBRARY_URL,
  E2E_FAKE_SLACK_URL,
  E2E_FAKE_WEATHER_URL,
} from "./e2e-settings";

/**
 * Faux services des tests de bout en bout (lot 2), démarrés par
 * tests/support/e2e-run.ts AVANT Playwright et arrêtés après :
 *
 * - une fausse API Claude, commandée à distance par les tests
 *   (FakeAnthropicRemote : réponses préparées, compteur de requêtes) ;
 * - une fausse Open-Meteo ;
 * - une fausse application du méga hub (contrat SYLAS v1.0) qui se présente
 *   comme Powerchair Manager, avec des tâches et une demande fictives. Elle
 *   annonce toutes les capacités, fermeture comprise, pour éprouver tout le
 *   parcours du contrat ; le vrai Powerchair Manager est en lecture seule
 *   (tâches = « À faire » de sa console, pas de `close_task`) ;
 * - un faux serveur d'Actual Budget (lot 4) : l'API HTTP du branchement
 *   (mot de passe, liste des budgets). La lecture d'un budget, faite par le
 *   worker, est jouée par le test lui-même (tests/e2e/lot-04.spec.ts) ;
 * - une fausse Open Library (lot 8) : fiches et couvertures de livres fictifs ;
 * - un faux iRail (lot 20) : gares, trajets et perturbations de la SNCB ;
 * - une fausse API de Slack (lot 20) : messages privés et mentions fictifs ;
 * - une fausse API personnelle de Garmin (lot 20) : Body Battery et VFC fictives.
 *
 * Ports fixes (tests/support/e2e-settings.ts) : le serveur de SYLAS lancé par
 * Playwright les reçoit dans son environnement.
 */
export async function startE2eFakes(): Promise<{ stop: () => Promise<void> }> {
  const ai = new FakeAnthropic();
  ai.controlRoutes = true;
  await ai.start(Number(new URL(E2E_FAKE_AI_URL).port));

  const weather = await new FakeWeather().start(Number(new URL(E2E_FAKE_WEATHER_URL).port));

  const app = new FakeContractApp();
  app.appId = "powerchair-manager";
  app.name = "Powerchair Manager";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date());
  app.addTask({
    id: "pcm-t1",
    title: "Contrôler la batterie du fauteuil FR-102",
    priority: "urgent",
    dueOn: today,
    url: "https://pcm.example.test/taches/pcm-t1",
  });
  app.addTask({
    id: "pcm-t2",
    title: "Relancer le fournisseur de pneus",
    priority: "normal",
    url: "https://pcm.example.test/taches/pcm-t2",
  });
  app.addRequest({
    id: "pcm-d1",
    subject: "Fauteuil qui tire à gauche",
    priority: "high",
    requester: { name: "Camille Exemple", email: "camille@example.test" },
    url: "https://pcm.example.test/demandes/pcm-d1",
  });
  app.metrics = [{ key: "fauteuils-suivis", label: "Fauteuils suivis", value: 42, unit: null, period: null, trend: "up" }];
  await app.start(Number(new URL(E2E_FAKE_APP_URL).port));

  const actual = new FakeActualServer();
  actual.budgets = [
    { groupId: E2E_ACTUAL_BUDGETS.perso.groupId, name: E2E_ACTUAL_BUDGETS.perso.name, encryptKeyId: null, deleted: 0 },
    { groupId: E2E_ACTUAL_BUDGETS.tigerstorm.groupId, name: E2E_ACTUAL_BUDGETS.tigerstorm.name, encryptKeyId: "cle-e2e", deleted: 0 },
  ];
  await actual.start(Number(new URL(E2E_FAKE_ACTUAL_URL).port));

  const openLibrary = await new FakeOpenLibrary().start(Number(new URL(E2E_FAKE_OPENLIBRARY_URL).port));
  const irail = await new FakeIRail().start(Number(new URL(E2E_FAKE_IRAIL_URL).port));
  const googleRoutes = await new FakeGoogleRoutes().start(Number(new URL(E2E_FAKE_GOOGLE_ROUTES_URL).port));
  const slack = await new FakeSlack().start(Number(new URL(E2E_FAKE_SLACK_URL).port));
  const garmin = new FakeGarmin();
  const day = (offset: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date(Date.now() + offset * 86_400_000));
  garmin.hrvByDay.set(day(-1), 46).set(day(0), 52);
  garmin.batteryByDay.set(day(-1), 78).set(day(0), 88);
  await garmin.start(Number(new URL(E2E_FAKE_GARMIN_URL).port));

  return {
    stop: async () => {
      await Promise.all([
        ai.stop(),
        weather.stop(),
        app.stop(),
        actual.stop(),
        openLibrary.stop(),
        irail.stop(),
        slack.stop(),
        garmin.stop(),
        googleRoutes.stop(),
      ]);
    },
  };
}
