import Link from "@/components/link";
import { bandLabel, type BandCard } from "@/lib/hall-band";
import { HallPhoto } from "./hall-photo";

/**
 * Le Hall of Fame d'Aujourd'hui (plan unique 17, maquette M2) : un bandeau bleu
 * nuit, des cartes avec photo ou visuel neutre, une étiquette dorée et une
 * légende blanche. Le souvenir d'il y a un an vient en premier, souligné d'or,
 * et la carte suivante dépasse du bord : on voit qu'il y en a d'autres. Chaque
 * carte ouvre la fiche précise (trophée, billet, ligne de la bucket list) ou
 * l'album du voyage. Rien d'inventé : sans souvenir, le bandeau le dit.
 */
export function HallBand({ cards, today, idea }: { cards: BandCard[]; today: string; idea: { goalId: string; title: string } | null }) {
  return (
    <section className="panel s12 hall-band" id="hall-of-fame" aria-labelledby="t-hall-of-fame">
      <div className="hall-band-head">
        <h2 id="t-hall-of-fame">Hall of Fame</h2>
        <Link href="/hall-of-fame">Tout le Hall of Fame</Link>
      </div>
      {cards.length === 0 && !idea ? (
        <p className="hall-band-empty">
          Pas encore de souvenir : le premier trophée, le premier billet ou le premier voyage s&apos;afficheront ici.
        </p>
      ) : (
        <ul className="hall-cards" aria-label="Souvenirs et trophées">
          {cards.map((card) => (
            <li key={`${card.kind}-${card.id}`} data-anniversary={card.anniversary ?? undefined}>
              <Link className="hall-card" href={card.href}>
                <HallPhoto assetId={card.photo} kind={card.kind} />
                <span className="hall-card-text">
                  <span className="hall-label">{bandLabel(card, today)}</span>
                  <span className="hall-title">{card.title}</span>
                  {card.detail && <span className="hall-detail">{card.detail}</span>}
                </span>
              </Link>
            </li>
          ))}
          {idea && (
            <li>
              <Link className="hall-card" href={`/hall-of-fame/bucket-list#ligne-${idea.goalId}`}>
                <HallPhoto assetId={null} kind="idea" />
                <span className="hall-card-text">
                  <span className="hall-label">Idée du mois</span>
                  <span className="hall-title">{idea.title}</span>
                  <span className="hall-detail">Dans ta bucket list</span>
                </span>
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
