import { describe, expect, it } from "vitest";
import { buildDrafts, defaultProfile, toCsv } from "../lib/network";
import type { Connection } from "../lib/network";

// Fictional people only.
const base: Connection = {
  id: "a1",
  first_name: "Anna",
  last_name: "Beispiel",
  linkedin_url: "https://www.linkedin.com/in/fictional-anna",
  email: null,
  company: "Fiktiv Vermögensverwaltung GmbH",
  position: "Geschäftsführerin",
  connected_on: "2026-10-15",
  sector: "wealth",
  sector_label: "Vermögensverwaltung & Private Banking",
  seniority: "executive",
  seniority_label: "Geschäftsführung / Partner",
  relevant: true,
  score: 87,
  factors: [],
};
const profile = {
  ...defaultProfile,
  name: "Max Muster",
  study: "Wirtschaftsmathematik an der Universität Musterstadt",
};

describe("career network drafts", () => {
  it("asks seniors directly and formally", () => {
    const drafts = buildDrafts(base, profile);
    expect(drafts.map((d) => d.key)).toEqual(["direct", "call", "referral"]);
    const text = drafts[0].text;
    expect(text.startsWith("Hallo Anna Beispiel,")).toBe(true);
    expect(text).toContain("bei Fiktiv Vermögensverwaltung GmbH");
    expect(text).toContain("in der Vermögensverwaltung Fuß zu fassen");
    expect(text).toContain("Ihnen");
    expect(text.trim().endsWith("Max Muster")).toBe(true);
  });
  it("uses du and a referral ask for students", () => {
    const student = { ...base, seniority: "student" as const };
    const [first] = buildDrafts(student, profile);
    expect(first.key).toBe("referral");
    expect(first.text.startsWith("Hi Anna,")).toBe(true);
    expect(first.text).toContain("bei euch");
    expect(buildDrafts(student, profile, "sie")[0].text).toContain("Hallo Anna");
  });
  it("asks for an introduction outside the target sectors", () => {
    const other = { ...base, sector: "other" as const, relevant: false, company: "" };
    const drafts = buildDrafts(other, profile);
    expect(drafts).toHaveLength(1);
    expect(drafts[0].text).toContain(defaultProfile.target);
  });
  it("shows placeholders instead of inventing facts and avoids dashes", () => {
    const all = ["auto", "du", "sie"].flatMap((a) =>
      buildDrafts(base, defaultProfile, a as "auto"),
    );
    expect(all[0].text).toContain("[Dein Name]");
    expect(all[0].text).toContain("[Studiengang an der Uni]");
    for (const d of all) expect(d.text).not.toMatch(/[—–]/);
  });
  it("exports Excel-friendly CSV without formula injection", () => {
    const csv = toCsv(
      [{ ...base, company: "=HYPERLINK(1)" }],
      { a1: "contacted" },
      profile,
      "auto",
    );
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(1)"`);
    expect(csv).toContain(`"Angeschrieben"`);
  });
});
