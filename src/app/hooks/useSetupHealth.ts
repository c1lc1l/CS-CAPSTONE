import { useCallback, useEffect, useState } from "react";
import { useElectron } from "../ipc/useElectron";
import type { ElectronSchemaCheck } from "../../types/electron";
import { missingMigrations, summarizeMigrations, type MigrationStatus } from "../constants/migrations";

export interface SetupHealth {
  loading: boolean;
  /** Set when the check itself could not run (no cloud, no API key, wrong key). */
  error: string | null;
  checks: ElectronSchemaCheck[];
  statuses: MigrationStatus[];
  missing: number[];
  refresh: () => Promise<void>;
}

/** Runs the database schema probe once on mount and on demand. Admin only. */
export function useSetupHealth(): SetupHealth {
  const api = useElectron();
  const [checks, setChecks] = useState<ElectronSchemaCheck[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setChecks(await api.setup.schemaStatus());
      setError(null);
    } catch (e) {
      setChecks([]);
      setError(e instanceof Error ? e.message : "The setup check could not run.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { loading, error, checks, statuses: summarizeMigrations(checks), missing: missingMigrations(checks), refresh };
}
