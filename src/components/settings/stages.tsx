import type { ReactNode } from "react";

/**
 * Les quatre étages d'une page de réglage (01/01/2027, règle 7 des Réglages) : État, Branchements, Comportement,
 * Avancé — toujours dans cet ordre, pour qu'on sache où regarder d'une page à l'autre. Un étage est un simple groupe
 * titré : les panneaux qu'il contient gardent leur identifiant, donc les liens « #releve » d'ailleurs marchent encore.
 */
export const SETTING_STAGES = {
  etat: { step: 1, label: "État", text: "Ce qui marche, ce qui ne marche pas." },
  branchements: { step: 2, label: "Branchements", text: "Ce que SYLAS lit, et par où." },
  comportement: { step: 3, label: "Comportement", text: "Ce que SYLAS fait de ce qu'il lit." },
  avance: { step: 4, label: "Avancé", text: "Rarement utile." },
} as const;

export type SettingStageId = keyof typeof SETTING_STAGES;

export function SettingsStage({ stage, children }: { stage: Exclude<SettingStageId, "avance">; children: ReactNode }) {
  const { step, label, text } = SETTING_STAGES[stage];
  return (
    <div className="settings-stage" role="group" aria-labelledby={`etage-${stage}`}>
      <p className="settings-stage-title" id={`etage-${stage}`}>
        <b>
          {step} · {label}
        </b>
        <span className="tiny soft">{text}</span>
      </p>
      <div className="g">{children}</div>
    </div>
  );
}

/**
 * L'étage « Avancé » : replié, pour ne pas allonger la page de ce qui sert rarement. `open` le déplie d'office quand
 * il a quelque chose à signaler ; le navigateur le déplie aussi quand un lien vise un panneau qu'il contient. Rien n'y
 * est retiré : tout reste dans la page, à un appui.
 */
export function SettingsAdvanced({ summary, open = false, children }: { summary: string; open?: boolean; children: ReactNode }) {
  const { step, label } = SETTING_STAGES.avance;
  return (
    <details className="settings-stage settings-advanced" open={open}>
      <summary className="settings-stage-title">
        <b>
          {step} · {label}
        </b>
        <span className="tiny soft">{summary}</span>
      </summary>
      <div className="g">{children}</div>
    </details>
  );
}
