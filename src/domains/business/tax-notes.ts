/**
 * Repères fiscaux belges pour les revenus qu'une société verse à Alex (Prêt),
 * relevés le 15 décembre 2026. Ce sont des repères à vérifier avec un
 * comptable, pas un conseil : chaque ligne dit d'où elle vient, et la date du
 * relevé est affichée pour qu'un repère ancien se remarque.
 */
export const TAX_NOTES_CHECKED_ON = "2026-12-15";

/** Droits d'auteur : plafond annuel du régime favorable en 2026 (revenus 2026). */
export const ROYALTIES_CAP_2026_EUR = 77_220;

export const TAX_NOTES: readonly { title: string; text: string }[] = [
  {
    title: "Droits d'auteur sur le logiciel",
    text: "Précompte de 15 % sur le brut (sans forfait de frais pour un logiciel), tant que l'année reste sous 77 220 € et que les droits ne dépassent pas 30 % de tes revenus professionnels. Au-delà, la part en trop est imposée comme un revenu professionnel.",
  },
  {
    title: "Dividendes",
    text: "Précompte ordinaire de 30 %. Avec le VVPR-bis (apport en numéraire dans une petite société, actions nominatives), 15 % jusqu'au 30 juin 2026, puis 18 %. Une première tranche de dividendes est exonérée à la déclaration.",
  },
  {
    title: "Réserve de liquidation",
    text: "10 % à la constitution, puis 9,8 % de plus à la distribution après trois ans : peut coûter moins qu'un dividende ordinaire si l'argent peut attendre.",
  },
  {
    title: "Ce que fait SYLAS",
    text: "Il additionne les versements de l'année, le précompte retenu, et ce qui reste sous le plafond des droits d'auteur. Il ne calcule pas l'impôt final.",
  },
];
