/**
 * Le texte d'une demande de présentation, à relire et à envoyer soi-même (Communication V7, étape 09C). Rien n'est
 * envoyé ni enregistré, et le texte ne prétend rien de plus que ce que le chemin montre.
 */
export function introductionText(intermediary: string, target: string): string {
  return `Bonjour ${intermediary.split(" ")[0]},\n\nJe cherche à entrer en contact avec ${target}. Je crois que vous vous connaissez : accepterais-tu de nous présenter ?\n\nSi ce n'est pas le bon moment, aucun souci.\n\nMerci d'avance,`;
}
