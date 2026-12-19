export const platforms = ["WhatsApp", "Messenger", "Instagram", "LinkedIn"] as const;
export type Platform = (typeof platforms)[number];
export const destination: Record<Platform, string> = {
  WhatsApp: "https://web.whatsapp.com/",
  Messenger: "https://www.facebook.com/messages/",
  Instagram: "https://www.instagram.com/direct/inbox/",
  LinkedIn: "https://www.linkedin.com/messaging/",
};
export type Preview = { sender: string; text: string; received: string };
function dateOf(d: Date) {
  if (!Number.isFinite(d.getTime()) || d.getFullYear() < 2000 || d.getTime() > Date.now() + 60000) return "";
  return d.toISOString();
}
// WhatsApp stocke l'heure locale sans fuseau. L'aperçu permet de la corriger avant tout envoi.
function whatsapp(raw: string) {
  const out: Preview[] = [];
  let current: Preview | undefined;
  for (const line of raw.replace(/[\u200e\u200f]/g, "").split(/\r?\n/)) {
    const match = /^\[?(\d{1,2})[./-](\d{1,2})[./-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s*(?:-\s+)?(.*)$/.exec(line);
    if (!match) {
      if (current && current.text.length < 4000) current.text += "\n" + line;
      continue;
    }
    current = undefined;
    const [, day, month, year, h, m, s, body] = match;
    const parts = /^([^:]{1,120}): (.+)$/.exec(body ?? "");
    if (!parts) continue;
    const d = new Date(
      Number(year) + (year?.length === 2 ? 2000 : 0),
      Number(month) - 1,
      Number(day),
      Number(h),
      Number(m),
      Number(s ?? 0),
    );
    if (d.getDate() !== Number(day) || d.getMonth() + 1 !== Number(month) || d.getHours() !== Number(h) || d.getMinutes() !== Number(m))
      continue;
    current = { sender: parts[1]!, text: parts[2]!, received: dateOf(d) };
    out.push(current);
  }
  return out;
}
function linkedin(raw: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i <= raw.length; i++) {
    const ch = raw[i] ?? "\n";
    if (ch === '"') {
      if (quoted && raw[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (ch === "," || ch === "\n")) {
      row.push(value.trim());
      value = "";
      if (ch === "\n") {
        rows.push(row);
        row = [];
      }
    } else value += ch;
  }
  if (quoted) throw Error("CSV incomplet.");
  const head = rows.shift()?.map((v) => v.toUpperCase()) ?? [];
  return rows.map((r) => ({
    sender: r[head.indexOf("FROM")] ?? "",
    text: r[head.indexOf("CONTENT")] ?? "",
    received: dateOf(new Date(r[head.indexOf("DATE")] ?? "")),
  }));
}
export function previewFile(platform: Platform, raw: string): Preview[] {
  if (raw.length > 2000000) throw Error("Fichier trop volumineux.");
  let entries: Preview[];
  if (platform === "WhatsApp") entries = whatsapp(raw);
  else if (platform === "LinkedIn") entries = linkedin(raw);
  else {
    const data = JSON.parse(raw);
    if (!Array.isArray(data?.messages)) throw Error("Export non reconnu.");
    entries = data.messages.flatMap((m: unknown) => {
      if (!m || typeof m !== "object") return [];
      const row = m as Record<string, unknown>;
      return typeof row.sender_name === "string" && typeof row.content === "string" && typeof row.timestamp_ms === "number"
        ? [{ sender: row.sender_name, text: row.content, received: dateOf(new Date(row.timestamp_ms)) }]
        : [];
    });
  }
  return entries
    .filter((p) => p.sender.trim() && p.text.trim() && p.received)
    .sort((a, b) => b.received.localeCompare(a.received))
    .slice(0, 200);
}
