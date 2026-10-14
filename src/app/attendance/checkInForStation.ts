import type { ElectronAPI } from "../../types/electron";
import { getComlab } from "../data/comlabs";
import { findActiveClass } from "./attendanceStatus";

/**
 * Check a student in at this station, linking the row to whichever class is
 * scheduled in the station's comlab right now (or the one whose code they used). With no scheduled class the
 * row keeps classId null and shows up as a walk-in. Best-effort: callers
 * swallow errors because attendance must never block sign-in.
 */
export async function checkInForStation(api: ElectronAPI, studentEmail: string, knownClassId?: number | null): Promise<void> {
  const station = await api.labStation.get();
  const def = getComlab(station.comlabId);

  let classId: number | null = null;
  let professorName = "";
  try {
    const classes = await api.classes.list({ comlabId: def.id });
    // A student who signed in with a class code is in that class, even if another class overlaps it.
    const active =
      (knownClassId != null ? classes.find((c) => c.id === knownClassId) : undefined) ??
      findActiveClass(classes, def.id, Date.now());
    if (active) {
      classId = active.id;
      professorName = active.professorName || professorName;
    }
  } catch {
    /* class lookup is optional; the row is recorded as a walk-in with no professor */
  }

  await api.attendance.checkIn({
    studentEmail,
    comlabId: def.id,
    comlabLabel: def.label,
    workstationLabel: station.workstationLabel,
    professorName,
    classId,
  });
}
