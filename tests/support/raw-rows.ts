/**
 * Des lignes lues telles quelles en base, en texte, pour vérifier qu'une
 * valeur sensible n'y est pas en clair. Les horodatages sont retirés : les
 * secondes et millièmes d'une écriture (« …:55.2xxZ ») contiennent par hasard
 * « 55.2 » ou « 18.4 », et le test échouait alors une fois sur cent.
 */
export function rawText(rows: unknown): string {
  const text = JSON.stringify(rows).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, "");
  if (/\d{2}:\d{2}:\d{2}\.\d/.test(text)) throw new Error("rawText : un horodatage est resté dans le texte");
  return text;
}
