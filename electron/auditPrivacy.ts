/**
 * What an executed action's evidence may put into an audit row.
 *
 * Accountability needs the kind of action, who, when and the outcome, not personal content (RA 10173
 * data minimization; sprint task T-02). Reading a file through the assistant returns the file's text
 * as evidence so the assistant can show it to the student; that text must not be copied into the
 * audit log, which is uploaded to the cloud. The path and size stay, so the row still says what
 * happened.
 *
 * Pure, so it is tested without Electron (auditPrivacy.test.mjs).
 */
export function evidenceForAudit(evidence: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!evidence) return null;
  const { content, ...rest } = evidence;
  return content === undefined ? rest : { ...rest, contentOmitted: true };
}
