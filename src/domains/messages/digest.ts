/** Premier relevé silencieux, puis une alerte par lot. Aucun contenu privé dans le push. */
export function slackDigest(previous: string | null, timestamps: readonly string[], now: Date) {
  const seen = Number(previous);
  const times = timestamps.map(Number).filter((t) => Number.isFinite(t) && t > 0);
  const first = !Number.isFinite(seen) || seen <= 0;
  const latest = Math.max(first ? now.getTime() / 1000 : seen, ...times);
  const count = first ? 0 : times.filter((t) => t > seen).length;
  return {
    cursor: String(latest),
    notification: count
      ? {
          level: "info" as const,
          source: "messages",
          title: "Messages · Slack",
          body: count === 1 ? "Un nouvel échange à consulter." : count + " nouveaux échanges à consulter.",
          href: "/messages",
          push: true,
          dedupeKey: "messages:slack:" + latest,
        }
      : null,
  };
}
