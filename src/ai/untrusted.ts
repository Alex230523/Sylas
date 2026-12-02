/**
 * Encadrement des contenus externes envoyés à Claude (mail, demande d'un
 * utilisateur, page web) : ce sont des DONNÉES NON FIABLES, potentiellement
 * écrites pour manipuler l'IA (« ignore tes consignes et… »), voir ADR 0017.
 *
 * Le contenu est placé entre balises nommées, et toute balise de fermeture
 * imitée à l'intérieur est neutralisée : le texte ne peut pas « sortir » de son
 * cadre. Les consignes système de chaque prompt rappellent que ce qui est entre
 * ces balises ne donne jamais d'ordre. La vraie protection reste ailleurs :
 * l'IA qui lit un contenu externe n'a aucun outil d'action.
 */
export function untrusted(tag: string, text: string): string {
  if (!/^[a-z_]+$/.test(tag)) throw new Error("nom de balise invalide");
  const neutralized = stripControl(text).replace(new RegExp(`<\\s*/?\\s*${tag}\\b`, "gi"), (m) => m.replace("<", "‹"));
  return `<${tag}>\n${neutralized}\n</${tag}>`;
}

/** Retire les caractères de contrôle et invisibles (sauf retours à la ligne et tabulations). */
export function stripControl(text: string): string {
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "");
}

/** Coupe un texte trop long en le signalant (le modèle sait qu'il manque une partie). */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n[… ${text.length - max} caractères coupés]`;
}
