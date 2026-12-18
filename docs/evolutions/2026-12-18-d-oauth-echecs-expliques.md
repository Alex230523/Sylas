# 2026-12-18 — D — Branchements OAuth : chaque échec expliqué (plan unique, étape 06)

Un retour de Google, Microsoft ou Strava refusé pour une connexion de plus de 30 minutes affiche une phrase et le bouton « Reconfirmer mon identité », sur la page d'où Alex est parti, au lieu d'un code. Avant de quitter SYLAS, le navigateur vérifie que l'adresse d'autorisation part en HTTPS chez le fournisseur choisi. Les protections (30 minutes, état à usage unique, PKCE) ne changent pas.

Détail, tests et limites : [PLAN-UNIQUE.md](../PLAN-UNIQUE.md), étape 06.
