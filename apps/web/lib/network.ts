// Career network: types, message drafts and export for the user's own
// LinkedIn connections export. Drafts are plain text; nothing is sent.

export type Sector =
  | "wealth"
  | "pe_vc"
  | "ib"
  | "asset_management"
  | "consulting"
  | "big4"
  | "bank"
  | "finance_other"
  | "other";
export type Seniority =
  | "executive"
  | "senior"
  | "professional"
  | "student"
  | "unknown";
export type Connection = {
  id: string;
  first_name: string;
  last_name: string;
  linkedin_url: string | null;
  email: string | null;
  company: string;
  position: string;
  connected_on: string | null;
  sector: Sector;
  sector_label: string;
  seniority: Seniority;
  seniority_label: string;
  relevant: boolean;
  score: number;
  factors: { label: string; points: number }[];
};
export type NetworkResult = {
  total: number;
  relevant: number;
  skipped: number;
  sectors: { key: Sector; label: string; count: number }[];
  top_companies: { company: string; sector: Sector; count: number }[];
  rows: Connection[];
  notice: string;
};
export type Profile = {
  name: string;
  study: string;
  goal: string;
  availability: string;
  pitch: string;
  target: string;
};
export type Anrede = "auto" | "du" | "sie";
export type Draft = { key: string; label: string; text: string };

export const statusLabels = {
  open: "Offen",
  contacted: "Angeschrieben",
  replied: "Antwort erhalten",
  meeting: "Gespräch",
  declined: "Kein Interesse",
} as const;
export type Status = keyof typeof statusLabels;

export const defaultProfile: Profile = {
  name: "",
  study: "",
  goal: "ein Praktikum oder eine Werkstudentenstelle",
  availability: "ab sofort",
  pitch: "",
  target: "in der Vermögensverwaltung, im Investment Banking oder im Private Equity",
};

const sectorIn: Record<Sector, string> = {
  wealth: "in der Vermögensverwaltung",
  pe_vc: "im Private Equity bzw. Venture Capital",
  ib: "im Investment Banking bzw. M&A",
  asset_management: "im Asset Management",
  consulting: "in der Unternehmensberatung",
  big4: "in der Wirtschaftsprüfung oder Transaktionsberatung",
  bank: "im Banking",
  finance_other: "in der Finanzbranche",
  other: "",
};

export const sectorTone: Record<Sector, string> = {
  wealth: "green",
  pe_vc: "purple",
  ib: "purple",
  asset_management: "green",
  consulting: "blue",
  big4: "blue",
  bank: "amber",
  finance_other: "amber",
  other: "light",
};

const fill = (value: string, placeholder: string) =>
  value.trim() || placeholder;

export function usesDu(connection: Connection, anrede: Anrede) {
  if (anrede !== "auto") return anrede === "du";
  return connection.seniority === "student";
}

export function buildDrafts(
  c: Connection,
  profile: Profile,
  anrede: Anrede = "auto",
): Draft[] {
  const du = usesDu(c, anrede);
  const name = fill(profile.name, "[Dein Name]");
  const study = fill(profile.study, "[Studiengang an der Uni]");
  const goal = fill(profile.goal, defaultProfile.goal);
  const when = profile.availability.trim() ? ` ${profile.availability.trim()}` : "";
  const pitch = profile.pitch.trim() ? ` ${profile.pitch.trim()}` : "";
  const target = fill(profile.target, defaultProfile.target);
  const area = c.sector === "other" ? target : sectorIn[c.sector];
  const company = c.company.trim();
  const at = company || (du ? "deinem Arbeitgeber" : "Ihrem Arbeitgeber");
  const hello = du
    ? `Hi ${c.first_name},`
    : `Hallo ${[c.first_name, c.last_name].filter(Boolean).join(" ")},`;
  const bye = `Viele Grüße\n${name}`;
  const intro = `Ich studiere ${study} und mein Ziel ist es, ${area} Fuß zu fassen.${pitch}`;

  if (!c.relevant) {
    return [
      {
        key: "intro",
        label: "Kontakt-Empfehlung",
        text: du
          ? `${hello}\n\nich hoffe, bei dir läuft alles gut! ${intro}\n\nKennst du zufällig jemanden ${target}, mit dem ich mich mal austauschen könnte? Ich suche gerade ${goal}${when} und würde mich über eine kurze Vorstellung riesig freuen.\n\n${bye}`
          : `${hello}\n\nwir sind hier auf LinkedIn vernetzt, deshalb wende ich mich mit einer kurzen Frage an Sie. ${intro}\n\nKennen Sie jemanden ${target}, mit dem ich mich austauschen könnte? Ich suche gerade ${goal}${when} und wäre für eine kurze Vorstellung sehr dankbar.\n\n${bye}`,
      },
    ];
  }

  const direct: Draft = {
    key: "direct",
    label: "Direkte Anfrage",
    text: du
      ? `${hello}\n\nwir sind hier schon vernetzt, deshalb melde ich mich direkt bei dir. ${intro}\n\nGerade suche ich ${goal}${when} und würde diese Erfahrung am liebsten bei ${at} sammeln. Weißt du, ob es bei euch aktuell eine Möglichkeit gibt, oder an wen ich mich am besten wende?\n\nÜber eine kurze Rückmeldung würde ich mich sehr freuen.\n\n${bye}`
      : `${hello}\n\nwir sind hier auf LinkedIn vernetzt, deshalb melde ich mich direkt bei Ihnen. ${intro}\n\nGerade suche ich ${goal}${when} und würde diese Erfahrung am liebsten bei ${at} sammeln. Gibt es bei Ihnen aktuell eine Möglichkeit, oder können Sie mir sagen, an wen ich mich am besten wende?\n\nÜber eine kurze Rückmeldung würde ich mich sehr freuen.\n\n${bye}`,
  };
  const call: Draft = {
    key: "call",
    label: "Kurzer Austausch",
    text: du
      ? `${hello}\n\n${intro}\n\nDein Weg zu ${at} interessiert mich sehr. Hättest du in den nächsten Wochen 15 Minuten für einen kurzen Call? Mich würde vor allem interessieren, wie du reingekommen bist und worauf es bei euch für Praktikanten und Werkstudenten ankommt.\n\n${bye}`
      : `${hello}\n\n${intro}\n\nIhr Weg zu ${at} interessiert mich sehr. Hätten Sie in den nächsten Wochen 15 Minuten für einen kurzen Austausch? Mich würde vor allem interessieren, worauf es beim Einstieg ankommt und was bei Ihnen für Praktikanten und Werkstudenten wichtig ist.\n\n${bye}`,
  };
  const referral: Draft = {
    key: "referral",
    label: "Tipp & Empfehlung",
    text: du
      ? `${hello}\n\nich hab gesehen, dass du bei ${at} bist. Ich studiere ${study} und suche gerade ${goal}${when}, am liebsten ${area}.${pitch}\n\nWie gefällt es dir dort? Und weißt du, ob bei euch gerade jemand gesucht wird? Über einen Tipp oder eine kurze Empfehlung würde ich mich riesig freuen.\n\n${bye}`
      : `${hello}\n\nich habe gesehen, dass Sie bei ${at} tätig sind. Ich studiere ${study} und suche gerade ${goal}${when}, am liebsten ${area}.${pitch}\n\nWissen Sie, ob in Ihrem Bereich oder in einem anderen Team aktuell jemand gesucht wird? Über einen Hinweis oder eine kurze Empfehlung würde ich mich sehr freuen.\n\n${bye}`,
  };
  // Seniors decide, peers refer: put the most fitting ask first.
  if (c.seniority === "executive" || c.seniority === "senior")
    return [direct, call, referral];
  if (c.seniority === "student") return [referral, call, direct];
  return [call, referral, direct];
}

const csvCell = (value: string | number) => {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // no spreadsheet formulas
  return `"${text.replace(/"/g, '""')}"`;
};

export function toCsv(
  rows: Connection[],
  statuses: Record<string, Status>,
  profile: Profile,
  anrede: Anrede,
) {
  const header = [
    "Vorname",
    "Nachname",
    "Unternehmen",
    "Position",
    "Branche",
    "Ebene",
    "Priorität",
    "Status",
    "Vernetzt seit",
    "LinkedIn",
    "Textvorschlag",
  ];
  const lines = rows.map((r) =>
    [
      r.first_name,
      r.last_name,
      r.company,
      r.position,
      r.sector_label,
      r.seniority_label,
      r.score,
      statusLabels[statuses[r.id] || "open"],
      r.connected_on || "",
      r.linkedin_url || "",
      buildDrafts(r, profile, anrede)[0].text,
    ]
      .map(csvCell)
      .join(";"),
  );
  return "﻿" + [header.map(csvCell).join(";"), ...lines].join("\r\n");
}

// Browser storage is a per-device convenience and may be unavailable.
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
