/**
 * The labs Runa covers. Only identity lives here: which comlabs exist and how they are named.
 * Everything that changes (who teaches, what is scheduled, which PCs exist, who is signed in)
 * comes from the database through classes, stations and attendance.
 */

export const COMLAB_IDS = ["08", "09", "10", "11", "12"] as const;
export type ComlabId = (typeof COMLAB_IDS)[number];

export interface ComlabDefinition {
  id: ComlabId;
  /** e.g. COMLAB 08 */
  label: string;
  /** Key used by the institutional audit tabs (COMLAB 8 … 12) */
  auditLogKey: string;
}

export const COMLAB_DEFINITIONS: readonly ComlabDefinition[] = COMLAB_IDS.map((id) => ({
  id,
  label: `COMLAB ${id}`,
  auditLogKey: `COMLAB ${Number(id)}`,
}));

export function getComlab(id: string): ComlabDefinition {
  return COMLAB_DEFINITIONS.find((c) => c.id === id) ?? COMLAB_DEFINITIONS[0];
}
