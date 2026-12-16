import Link from "next/link";
import { memberSpaces, SPACES } from "@/domains/members/members";
import { getPool } from "@/server/runtime";
import { requireMemberPage } from "@/server/session";

export const metadata = { title: "Mon espace" };

/**
 * Accueil d'un proche (lot 16). Les espaces qu'Alex lui a ouverts sont listés ;
 * leur contenu arrive dans les parties suivantes du lot.
 */
export default async function MembersHomePage() {
  const session = await requireMemberPage();
  const spaces = await memberSpaces(getPool(), session.userId);
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Bonjour {session.name}</h1>
        <p className="page-intro">Ce qu&apos;Alex partage avec toi dans SYLAS.</p>
      </div>
      <section className="panel" aria-labelledby="espaces">
        <h2 id="espaces" className="lbl">
          <span>Tes espaces</span>
        </h2>
        {spaces.length ? (
          <ul className="list">
            {spaces.map((s) => (
              <li key={s.space} className="row">
                <span>
                  <strong>{SPACES[s.space].label}</strong> <span className="tiny soft">· {SPACES[s.space].hint}</span>
                </span>
                <span className="tiny mono muted">{s.level === "write" ? "lecture et écriture" : "lecture"} · bientôt ici</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="soft">Alex ne t&apos;a encore ouvert aucun espace.</p>
        )}
      </section>
      <p className="tiny soft">
        <Link href="/proches/securite">Sécurité de mon compte</Link>
      </p>
    </div>
  );
}
