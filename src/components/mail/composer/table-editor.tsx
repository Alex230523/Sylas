"use client";

import { useState } from "react";
import { TABLE_PHONE_COLUMNS, type TableBlock } from "@/domains/mail/compose-doc";
import { TABLE_LIMITS, tableAddColumn, tableAddRow, tableRemoveColumn, tableRemoveRow, tableSetCell } from "@/domains/mail/compose-ops";

/**
 * Un tableau simple (11.2, capacité 9) : des cases de texte, une première ligne d'en-têtes facultative, des lignes et
 * des colonnes qu'on ajoute ou retire autour de la case où l'on se trouve. Pas de fusion ni de largeur réglable : un
 * tableau de mail doit rester lisible partout. Au-delà de quatre colonnes, l'écran prévient du débordement sur
 * téléphone (le même avertissement revient avant l'envoi).
 */
export function TableEditor({
  table,
  index,
  onType,
  onStructure,
}: {
  table: TableBlock;
  index: number;
  /** Une frappe dans une case : pas une « manipulation » à annuler une par une. */
  onType: (table: TableBlock) => void;
  onStructure: (table: TableBlock, message: string) => void;
}) {
  const [cell, setCell] = useState({ row: 0, column: 0 });
  const columns = table.rows[0]!.length;
  const row = Math.min(cell.row, table.rows.length - 1);
  const column = Math.min(cell.column, columns - 1);
  return (
    <div className="table-editor">
      <div className="table-editor-scroll">
        <table>
          <caption className="sr">Tableau {index + 1}</caption>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i} data-header={table.header && i === 0 ? "yes" : undefined}>
                {r.map((value, j) => (
                  <td key={j}>
                    <input
                      className="table-cell"
                      value={value}
                      maxLength={2000}
                      aria-label={`${table.header && i === 0 ? "En-tête" : "Ligne " + (table.header ? i : i + 1)}, colonne ${j + 1}`}
                      onFocus={() => setCell({ row: i, column: j })}
                      onChange={(e) => onType(tableSetCell(table, i, j, e.target.value))}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="cluster table-editor-tools" role="toolbar" aria-label={`Lignes et colonnes du tableau ${index + 1}`}>
        <button
          type="button"
          className="btn small"
          disabled={table.rows.length >= TABLE_LIMITS.rows}
          onClick={() => onStructure(tableAddRow(table, row + 1), "Ligne ajoutée.")}
        >
          Ajouter une ligne
        </button>
        <button
          type="button"
          className="btn small"
          disabled={columns >= TABLE_LIMITS.columns}
          onClick={() => onStructure(tableAddColumn(table, column + 1), "Colonne ajoutée.")}
        >
          Ajouter une colonne
        </button>
        <button
          type="button"
          className="btn small"
          disabled={table.rows.length <= 1}
          onClick={() => onStructure(tableRemoveRow(table, row), "Ligne supprimée.")}
        >
          Supprimer la ligne {row + 1}
        </button>
        <button
          type="button"
          className="btn small"
          disabled={columns <= 1}
          onClick={() => onStructure(tableRemoveColumn(table, column), "Colonne supprimée.")}
        >
          Supprimer la colonne {column + 1}
        </button>
        <label className="cluster tiny">
          <input
            type="checkbox"
            checked={table.header}
            onChange={(e) =>
              onStructure({ ...table, header: e.target.checked }, e.target.checked ? "En-têtes activés." : "En-têtes retirés.")
            }
          />
          Première ligne en en-tête
        </label>
      </div>
      {columns > TABLE_PHONE_COLUMNS && (
        <p className="tiny table-overflow" role="note">
          {columns} colonnes : sur un téléphone, ce tableau débordera probablement. Pense à en retirer ou à le découper.
        </p>
      )}
    </div>
  );
}
