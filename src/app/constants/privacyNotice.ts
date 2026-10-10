/**
 * The data-privacy notice shown to each person before they use Runa (RA 10173).
 *
 * Consent is recorded per person and per VERSION in the cloud. Change the text in a way that alters
 * what is collected or who sees it, and bump the version so everyone is asked again.
 * privacyNotice.test.mjs checks that the notice says what the app actually does.
 *
 * No imports, so node can load it in the test.
 */

export const PRIVACY_NOTICE_VERSION = "2026-10-v1";

export interface NoticeSection {
  heading: string;
  items: string[];
}

export const PRIVACY_NOTICE_INTRO =
  "Runa helps PCU-Dasmariñas run its computer laboratories: taking attendance, keeping lab PCs secure, and supporting exams. " +
  "Here is what it records about you, who can see it, and your rights.";

export const PRIVACY_NOTICE: NoticeSection[] = [
  {
    heading: "What Runa records",
    items: [
      "When you sign in and out, and which lab and PC you used (this is your attendance).",
      "A signal every few minutes that your session is still active, and how long the PC has gone without keyboard or mouse use.",
      "Lab security events: visits to websites on the lab's blocklist, USB drives plugged into the PC and their scan result, and what you launch or ask for inside Runa.",
      "During an exam, how many times the clipboard was cleared. Never what was on it.",
      "What you type to the Runa assistant is sent to an AI service to write a reply.",
    ],
  },
  {
    heading: "What Runa does not record",
    items: [
      "Your screen, your keystrokes, the contents of your files, or the contents of your clipboard.",
      "Your general browsing. Only visits that match the lab's blocklist are noted.",
    ],
  },
  {
    heading: "Who can see it",
    items: [
      "Lab administrators can see all of the above.",
      "Your professor sees attendance for their own class and a Normal, Watch or Anomalous indicator for students in it. They do not see your websites, files or USB devices.",
      "You can see your own activity inside Runa.",
    ],
  },
  {
    heading: "How long it is kept, and your rights",
    items: [
      "Records are kept for the period set by the lab administrator, one year by default, and then deleted.",
      "You may ask for a copy of your data (use \"Download my data\" in Runa), for corrections, or for your data to be erased, by contacting the lab administrator.",
      "Concerns can also be raised with the National Privacy Commission under the Data Privacy Act of 2012 (RA 10173).",
    ],
  },
  {
    heading: "A note on the safeguards",
    items: [
      "Runa's behaviour indicators are a prototype and are only a prompt for a person to look. They are never the sole basis for a decision about you.",
    ],
  },
];

/** The notice as plain text, for tests and for the data export. */
export function privacyNoticeText(): string {
  return [PRIVACY_NOTICE_INTRO, ...PRIVACY_NOTICE.flatMap((s) => [s.heading, ...s.items])].join("\n");
}
