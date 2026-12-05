import Link from "next/link";
import { notFound } from "next/navigation";
import { Bookcase } from "@/components/inventory/bookcase";
import { InventoryTabs } from "@/components/notes/tabs";
import { FURNITURE_STYLES, SITES } from "@/domains/homestead/plan-format";
import { furnitureView, shelfTargets } from "@/domains/inventory/library";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Meuble" };
export const dynamic = "force-dynamic";

/** Un meuble de près (lot 12, ADR 0039) : ses étagères en 3D et en liste, ses livres et (lot 12B) ses objets, leur place. */
export default async function FurniturePage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const view = await furnitureView(pool, id);
  if (!view) notFound();
  const targets = await shelfTargets(pool, view.site);
  const f = view.furniture;
  return (
    <div className="stack">
      <div>
        <p className="tiny muted">
          <Link href={`/inventaire/bibliotheque?maison=${view.site}`}>Bibliothèque · {SITES[view.site]}</Link>
          {f.roomName ? ` › ${f.roomName}` : ""}
        </p>
        <h1 className="page-title">{f.name}</h1>
        <p className="page-intro">
          {FURNITURE_STYLES[f.style].label}
          {FURNITURE_STYLES[f.style].surface ? "" : ` · ${f.columns} × ${f.rows} étagères`} · {f.books} livre{f.books > 1 ? "s" : ""}
          {f.objects ? `, ${f.objects} objet${f.objects > 1 ? "s" : ""}` : ""} · {Math.round(f.w * 100)} × {Math.round(f.h * 100)} ×{" "}
          {Math.round(f.d * 100)} cm. Les dimensions et la découpe se changent dans le{" "}
          <Link href={view.site === "home" ? "/maison/plan" : "/homestead/plan"}>plan 3D</Link>.
        </p>
      </div>
      <InventoryTabs current={null} />
      <Bookcase
        furniture={{ id: f.id, name: f.name, w: f.w, h: f.h, d: f.d, surface: FURNITURE_STYLES[f.style].surface }}
        shelves={view.shelves.map((s) => ({
          id: s.id,
          col: s.col,
          row: s.row,
          widthCm: s.widthCm,
          heightCm: s.heightCm,
          depthCm: s.depthCm,
          genre: s.genre,
          fill: s.fill,
          books: s.books.map((b) => ({
            id: b.id,
            kind: b.kind,
            category: b.category,
            depthCm: b.depthCm,
            fragile: b.fragile,
            title: b.title,
            authors: b.authors,
            genre: b.genre,
            thicknessMm: b.thicknessMm,
            heightCm: b.heightCm,
            spineColor: b.spineColor,
            hasCover: b.hasCover,
          })),
        }))}
        targets={targets}
        site={view.site}
      />
    </div>
  );
}
