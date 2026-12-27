/**
 * La langue d'un message (V7 MSG9, étape 17D), devinée sur la machine par ses petits mots. Pur.
 *
 * Quatre langues, celles que le traducteur local connaît. Un message trop court ou partagé entre deux langues (« Merci hé,
 * tot straks ») n'a pas de réponse : SYLAS ne traduit alors rien de lui-même, et laisse Alex choisir.
 */
export const LANGUAGES = ["fr", "nl", "en", "de"] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_NAMES: Record<Language, string> = { fr: "français", nl: "néerlandais", en: "anglais", de: "allemand" };

const WORDS: Record<Language, string> = {
  fr: `le la les des est et je tu vous nous il elle on que qui pour dans pas avec sur une un du au aux ce cette ces mon ma ton ta son sa
    mais merci salut bonjour bonsoir demain oui non ça à être suis es sont plus bien peux peut veux faut quand où si tout très aussi encore
    déjà voilà donc alors chez sans fait faire vais va moi toi lui leur ne me te se y`,
  nl: `de het een en ik je jij we wij jullie is niet van voor met op aan dat die maar ook nog wel naar om bij hebben heb heeft kan kunnen
    zijn ben bent was wat wie waar morgen vandaag bedankt hoi hallo ja geen ge gij u uw mij te als dan er hier zal zullen moet goed tot
    deze dit zo al door over uit straks groetjes graag`,
  en: `the a an and i you we they is are not of for with at that this but also still to have has can could be was what who where when
    tomorrow today thanks thank yes no your my will do don't i'm it it's if then there please let me in on as so all he she just`,
  de: `der die das ein eine einen und ich du wir ihr ist nicht von für mit auf an dass aber auch noch zu haben habe hat kann können sein
    bin war was wer wo morgen heute danke hallo ja kein mir mich dir dich als dann hier wird muss bitte am im um zum zur den dem es sie
    in so aus bei nach wie`,
};
const owners = new Map<string, Language[]>();
for (const language of LANGUAGES)
  for (const word of WORDS[language].split(/\s+/)) owners.set(word, [...(owners.get(word) ?? []), language]);

/** Ce qui n'est pas de la langue : adresses, liens, mentions. */
const NOISE = /https?:\/\/\S+|\S+@\S+|[@#]\S+/g;

export function detectLanguage(text: string): Language | null {
  const words =
    text
      .replace(NOISE, " ")
      .toLocaleLowerCase("fr")
      .replace(/’/g, "'")
      .match(/[\p{L}']+/gu) ?? [];
  const score: Record<Language, number> = { fr: 0, nl: 0, en: 0, de: 0 };
  for (const raw of words) {
    // « j'ai », « c'est », « qu'on » : l'élision suffit à reconnaître le français.
    if (/^(?:[cdjlnst]|qu|m)'\p{L}{2,}/u.test(raw)) score.fr += 2;
    const found = owners.get(raw.replace(/^'+|'+$/g, ""));
    // Un mot propre à une langue pèse deux fois plus qu'un mot partagé.
    for (const language of found ?? []) score[language] += found!.length === 1 ? 2 : 1;
  }
  const [first, second] = LANGUAGES.map((language) => ({ language, score: score[language] })).sort((a, b) => b.score - a.score);
  return first!.score >= 2 && first!.score >= second!.score * 1.5 ? first!.language : null;
}
