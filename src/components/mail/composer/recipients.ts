/**
 * À part de la fenêtre de rédaction : l'hôte (posé sur toutes les pages) en a besoin, et ne doit pas
 * charger la fenêtre entière pour autant.
 */
export const formatRecipients = (list: { name: string | null; address: string }[]) =>
  list.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ");
