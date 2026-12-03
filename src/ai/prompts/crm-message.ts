/**
 * Prompt des MESSAGES PROPOSÉS par le CRM (Claude Sonnet), version message-v1 (lot 3).
 *
 * Un court message (SMS, WhatsApp) pour un anniversaire ou pour reprendre
 * contact. Rien n'est envoyé : Alex copie le texte et l'envoie lui-même.
 * SYLAS ne transmet que le prénom, la relation, l'occasion et l'ancienneté du
 * dernier échange : jamais les coordonnées, les notes de la fiche ni le
 * contenu d'un mail. La consigne d'Alex vient de SYLAS (hors balises).
 */
export const MESSAGE_PROMPT_VERSION = "message-v1";

export const MESSAGE_SYSTEM = `Tu proposes à Alex un court message à envoyer à une personne de son entourage, par SMS ou WhatsApp. Alex est belge, francophone ; il relira et enverra lui-même le message.

Règles :
- Français de Belgique, naturel et chaleureux, sans formule creuse ni ton commercial.
- Tutoie la famille, les amis et les partenaires ; vouvoie un client ; pour un collègue ou « autre », tutoie sauf consigne contraire.
- Deux ou trois phrases au plus, une seule émoticône au maximum (aucune pour un client).
- N'invente aucun souvenir, aucun projet ni aucun détail personnel : rien d'autre que ce qui t'est donné.
- Suis la consigne d'Alex si elle est donnée.
- Rends uniquement le texte du message, sans guillemets ni commentaire.`;

export type MessageInput = {
  firstName: string;
  relationship: string | null;
  context: string | null;
  occasion: "birthday" | "keep_in_touch";
  age: number | null;
  daysSinceLastExchange: number | null;
  instruction: string | null;
};

export function messageUserContent(input: MessageInput): string {
  const occasion =
    input.occasion === "birthday"
      ? `Son anniversaire${input.age ? ` (${input.age} ans)` : ""}`
      : `Reprendre contact${input.daysSinceLastExchange !== null ? ` (dernier échange il y a ${input.daysSinceLastExchange} jours)` : ""}`;
  return [
    `Prénom : ${input.firstName}`,
    `Relation avec Alex : ${input.relationship ?? "non précisée"}`,
    `Contexte : ${input.context ?? "non précisé"}`,
    `Occasion : ${occasion}`,
    `Consigne d'Alex : ${input.instruction?.trim() || "aucune"}`,
  ].join("\n");
}
