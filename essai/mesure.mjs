import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { modele, moteur, traduire } from "./moteur.mjs";
const T = {
  nl: ["Hoi Alex, kan je zaterdag om 10u30 aan de sporthal zijn?", "De training van morgen gaat niet door, de zaal is bezet.", "Ik stuur je straks de factuur van € 1.250,50 door.", "Merci hé, tot sebiet!", "Heb je de batterij van de rolstoel van Thomas al opgeladen? Anders kunnen we niet spelen.", "Ge moet u geen zorgen maken, 't komt wel goed.", "Bekijk https://club.example.test/plan?dag=3 en laat iets weten vóór 15 januari.", "We hebben nog twee vrijwilligers nodig voor de bar.", "Finaal vertrekken we niet om 9u maar om 8u15 aan het station van Mechelen.", "Ok top 👍", "Zeg niet tegen Lou dat we een verrassing plannen.", "Kunt u bevestigen dat de subsidie van 3 400 euro werd gestort op 12/11?"],
  en: ["Hey Alex, are you free on Saturday at 10:30?", "Practice is cancelled tomorrow, the gym is booked.", "I'll send you the invoice for €1,250.50 later today.", "No worries, talk soon!", "Could you please confirm the delivery of the five powerchairs by January 15?", "Don't tell Lou we're planning a surprise.", "The guards need to be bolted before the match.", "I'm running late, start without me."],
  de: ["Kannst du am Samstag um 10:30 Uhr in der Halle sein?", "Das Training fällt morgen aus.", "Bitte sag Lou nichts von der Überraschung.", "Wir brauchen noch zwei Freiwillige für die Theke."],
  fr: ["Salut Thomas, je serai là samedi à 10 h 30.", "Merci pour la facture de 1 250,50 €, je la paie avant le 15 janvier.", "Peux-tu charger la batterie du fauteuil ce soir ?", "On part finalement à 8 h 15 de la gare de Malines, pas à 9 h.", "Ne dis rien à Lou, c'est une surprise.", "Pourriez-vous confirmer le versement de la subvention ?"],
};
const t0 = performance.now();
const M = await moteur(process.argv[2]);
console.log(`moteur prêt en ${Math.round(performance.now() - t0)} ms`);
for (const genre of ["base-memory"]) {
  const service = new M.BlockingService({ cacheSize: 0 }), m = {};
  const chemins = { "nl-fr": ["nlen", "enfr"], "en-fr": ["enfr"], "de-fr": ["deen", "enfr"], "fr-nl": ["fren", "ennl"], "fr-en": ["fren"], "en-nl": ["ennl"] };
  T.en2 = T.en;
  for (const p of chemins[process.argv[4]]) {
    const d = `${process.argv[3]}/models/${genre}/${p}`, f = (x) => readFileSync(`${d}/${readdirSync(d).find((n) => n.startsWith(x))}`);
    const t = performance.now(); m[p] = modele(M, { model: f("model"), lex: f("lex"), vocab: f("vocab") });
    console.log(`${genre} ${p} chargé en ${Math.round(performance.now() - t)} ms`);
  }
  { const [de, vers] = process.argv[4].split("-"), chemin = chemins[process.argv[4]];
    console.log(`== ${genre} ${de} vers ${vers}`);
    for (const x of T[de]) { const t = performance.now(); const [y] = traduire(M, service, chemin.map((c) => m[c]), [x]); console.log(`${String(Math.round(performance.now() - t)).padStart(5)} ms | ${x}\n         | ${y}`); }
  }
  console.log(`mémoire ${Math.round(process.memoryUsage().rss / 1048576)} Mo`);
  service.delete(); for (const k in m) m[k].delete();
}
