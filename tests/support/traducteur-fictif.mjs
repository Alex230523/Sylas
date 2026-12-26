/** Un moteur de traduction inventé, à la place de Bergamot derrière le vrai `deploy/traduction/serveur.mjs` (17D). */
const DICT = {
  "nl-fr": {
    "Hoi Alex, kan je zaterdag om 10u30 aan de sporthal zijn?": "Salut Alex, peux-tu être à la salle de sport samedi à 10h30 ?",
    "De training van morgen gaat niet door om 19u, vraag het aan Thomas.": "L'entraînement de demain est annulé.",
    "Sebiet!": "À tout de suite !",
    "Ja, ik ben er zaterdag.": "Oui, je serai là samedi.",
  },
  "fr-nl": { "Oui, je serai là samedi.": "Ja, ik ben er zaterdag." },
  "fr-en": { "Oui, je serai là samedi.": "Yes, I will be there on Saturday." },
  "en-fr": { "Yes, I will be there on Saturday.": "Oui, je serai là samedi." },
};
const sens = process.argv[2];
process.on("message", (textes) => {
  if (textes.includes("MEURS")) process.exit(3);
  if (textes.includes("DORS")) return;
  process.send(textes.map((t) => DICT[sens]?.[t] ?? `[${sens}] ${t}`));
});
process.on("disconnect", () => process.exit(0));
process.send("pret");
