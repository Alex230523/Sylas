# 2026-12-27 — B — La police de l'interface redevient Inter

Alex, le 27/12 : « je préférais la police d'avant, pourquoi elle a changé ? »

Elle a changé avec le style Givre (lot 1, 23/12/2026, ADR 0057) : Plus Jakarta Sans avait remplacé Inter. Le reste
du style Givre lui plaît ; la police, non.

- `--font-ui` revient à Inter (`src/app/globals.css`).
- Plus Jakarta Sans n'est plus chargée (`src/app/fonts.ts`) ni installée (`package.json`) : un fichier de police en
  moins à télécharger.
- ADR 0057 et `docs/DESIGN.md` amendés.

Les tailles et les graisses du style Givre ne changent pas.
