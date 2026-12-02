"use client";
import { useMemo, useState } from "react";
import {
  Briefcase,
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import { request } from "@/lib/api";
import {
  buildDrafts,
  defaultProfile,
  load,
  save,
  sectorTone,
  statusLabels,
  toCsv,
  usesDu,
} from "@/lib/network";
import type {
  Anrede,
  Connection,
  NetworkResult,
  Profile,
  Sector,
  Seniority,
  Status,
} from "@/lib/network";
import { Badge, ErrorNote, Heading, Modal, Spinner } from "./ui";

const EXPORT_URL = "https://www.linkedin.com/mypreferences/d/download-my-data";
const PROFILE_KEY = "prospectos.network.profile";
const PAGE = 50;

type Stored = {
  result: NetworkResult | null;
  statuses: Record<string, Status>;
  analyzedAt: string;
};

export function CareerNetwork({
  base,
  workspaceId,
  csrf,
  notify,
}: {
  base: string;
  workspaceId: string;
  csrf: string;
  notify: (s: string) => void;
}) {
  const storeKey = `prospectos.network.v1.${workspaceId}`;
  const [stored, setStored] = useState<Stored>(() =>
    load<Stored>(storeKey, { result: null, statuses: {}, analyzedAt: "" }),
  );
  const [profile, setProfile] = useState<Profile>(() =>
    load<Profile>(PROFILE_KEY, defaultProfile),
  );
  const [anrede, setAnrede] = useState<Anrede>("auto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sector, setSector] = useState<Sector | "relevant" | "all">(
    "relevant",
  );
  const [seniority, setSeniority] = useState<Seniority | "all">("all");
  const [status, setStatus] = useState<Status | "all">("all");
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<Connection | null>(null);
  const [profileOpen, setProfileOpen] = useState(!profile.name);
  const { result, statuses } = stored;

  function persist(next: Stored) {
    setStored(next);
    if (!save(storeKey, next))
      notify("Browser-Speicher voll oder gesperrt. Status gilt nur bis zum Neuladen.");
  }
  function updateProfile(patch: Partial<Profile>) {
    const next = { ...profile, ...patch };
    setProfile(next);
    save(PROFILE_KEY, next);
  }
  function setRowStatus(id: string, value: Status) {
    persist({ ...stored, statuses: { ...statuses, [id]: value } });
  }

  async function analyze(file: File) {
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const data = await request<NetworkResult>(
        `${base}/network/analyze`,
        { method: "POST", body },
        csrf,
      );
      // Keep earlier status for people that appear again.
      persist({ result: data, statuses, analyzedAt: new Date().toISOString() });
      setShown(PAGE);
      notify(
        `${data.total} Kontakte ausgewertet, ${data.relevant} in deinen Zielbranchen.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const rows = useMemo(() => {
    if (!result) return [];
    const q = search.trim().toLowerCase();
    return result.rows.filter(
      (r) =>
        (sector === "all" ||
          (sector === "relevant" ? r.relevant : r.sector === sector)) &&
        (seniority === "all" || r.seniority === seniority) &&
        (status === "all" || (statuses[r.id] || "open") === status) &&
        (!q ||
          `${r.first_name} ${r.last_name} ${r.company} ${r.position}`
            .toLowerCase()
            .includes(q)),
    );
  }, [result, search, sector, seniority, status, statuses]);

  function exportCsv() {
    const blob = new Blob([toCsv(rows, statuses, profile, anrede)], {
      type: "text/csv;charset=utf-8",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "karriere-netzwerk.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  const contacted = Object.values(statuses).filter((s) => s !== "open").length;

  return (
    <>
      <Heading
        eyebrow="KARRIERE-NETZWERK"
        title="Wer aus deinem Netzwerk bringt dich rein?"
        description="Deine LinkedIn-Kontakte nach Arbeitgeber, Branche und Ebene sortiert, mit fertigen Nachrichten zum Kopieren."
      >
        {result && (
          <>
            <button className="button secondary" onClick={exportCsv}>
              <Download size={16} /> Liste exportieren
            </button>
            <label
              className="button secondary"
              style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}
            >
              <RefreshCw size={16} /> Neuer Export
              <input
                className="sr-only"
                type="file"
                accept=".csv,.zip,text/csv,application/zip"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) analyze(f);
                  e.target.value = "";
                }}
              />
            </label>
          </>
        )}
      </Heading>

      {!result && (
        <section className="panel padded">
          <div className="panel-head">
            <div>
              <h2>So bekommst du deine Kontaktliste</h2>
              <p>
                Offizieller LinkedIn-Datenexport statt Scraping: kein Risiko für
                dein Profil. Die Liste kommt meist nach wenigen Minuten per
                E-Mail.
              </p>
            </div>
            <Briefcase size={22} />
          </div>
          <ol className="next-steps">
            <li>
              Auf LinkedIn{" "}
              <a href={EXPORT_URL} target="_blank" rel="noreferrer">
                Datenkopie anfordern <ExternalLink size={12} />
              </a>{" "}
              öffnen.
            </li>
            <li>
              „Möchten Sie etwas Bestimmtes?“ wählen, nur <strong>Kontakte</strong>{" "}
              ankreuzen und „Archiv anfordern“ klicken.
            </li>
            <li>
              Die ZIP aus der LinkedIn-Mail hier hochladen. Entpacken ist nicht
              nötig, Connections.csv geht auch.
            </li>
          </ol>
          <label className="upload-zone">
            {busy ? <Spinner /> : <Upload size={30} />}
            <strong>
              {busy ? "Kontakte werden ausgewertet …" : "ZIP oder Connections.csv auswählen"}
            </strong>
            <span>Wird nur ausgewertet, nicht in der Datenbank gespeichert · max. 10 MB</span>
            <input
              type="file"
              accept=".csv,.zip,text/csv,application/zip"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) analyze(f);
                e.target.value = "";
              }}
            />
          </label>
          <ErrorNote message={error} />
        </section>
      )}

      <section className="panel padded">
        <div className="panel-head">
          <div>
            <h2>Über dich (für die Nachrichten)</h2>
            <p>
              Einmal ausfüllen, wird nur in diesem Browser gespeichert. Fehlende
              Angaben erscheinen als [Platzhalter] im Text.
            </p>
          </div>
          <button
            className="button secondary small"
            onClick={() => setProfileOpen((v) => !v)}
          >
            {profileOpen ? "Einklappen" : "Bearbeiten"}
          </button>
        </div>
        {profileOpen && (
          <div className="form-grid">
            <label>
              Dein Name (Signatur)
              <input
                value={profile.name}
                placeholder="Vorname Nachname"
                onChange={(e) => updateProfile({ name: e.target.value })}
              />
            </label>
            <label>
              Studium
              <input
                value={profile.study}
                placeholder="Wirtschaftsmathematik an der Universität …"
                onChange={(e) => updateProfile({ study: e.target.value })}
              />
            </label>
            <label>
              Wonach suchst du?
              <input
                value={profile.goal}
                onChange={(e) => updateProfile({ goal: e.target.value })}
              />
            </label>
            <label>
              Ab wann?
              <input
                value={profile.availability}
                placeholder="ab sofort"
                onChange={(e) => updateProfile({ availability: e.target.value })}
              />
            </label>
            <label className="full-width">
              Ein Satz, der dich abhebt (optional)
              <input
                value={profile.pitch}
                placeholder="Nebenbei habe ich eigene Unternehmen aufgebaut und …"
                onChange={(e) => updateProfile({ pitch: e.target.value })}
              />
            </label>
            <label className="full-width">
              Zielbereich für Kontakte außerhalb der Finanzbranche
              <input
                value={profile.target}
                onChange={(e) => updateProfile({ target: e.target.value })}
              />
            </label>
          </div>
        )}
      </section>

      {result && (
        <>
          <ErrorNote message={error} />
          <div className="stats-grid">
            {[
              {
                key: "relevant" as const,
                label: "In Zielbranchen",
                count: result.relevant,
              },
              ...result.sectors.filter((s) => s.count > 0 && s.key !== "other"),
              { key: "all" as const, label: "Alle Kontakte", count: result.total },
            ].map((s) => (
              <button
                key={s.key}
                className="stat-card"
                aria-pressed={sector === s.key}
                style={sector === s.key ? { borderColor: "var(--accent)" } : undefined}
                onClick={() => {
                  setSector(s.key);
                  setShown(PAGE);
                }}
              >
                <div className="stat-top">
                  <span>{s.label}</span>
                </div>
                <strong>{s.count}</strong>
              </button>
            ))}
          </div>

          {result.top_companies.length > 0 && (
            <section className="panel padded">
              <div className="panel-head">
                <div>
                  <h2>Wo deine Kontakte arbeiten</h2>
                  <p>
                    Arbeitgeber in deinen Zielbranchen. Antippen filtert die
                    Liste. {contacted > 0 && `${contacted} Kontakte schon bearbeitet.`}
                  </p>
                </div>
              </div>
              <div className="pillar-tags">
                {result.top_companies.map((c) => (
                  <button
                    key={c.company}
                    className="button secondary small"
                    onClick={() => {
                      setSearch(c.company);
                      setSector("all");
                      setShown(PAGE);
                    }}
                  >
                    {c.company} · {c.count}
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="panel contacts-panel">
            <div className="table-toolbar" style={{ flexWrap: "wrap" }}>
              <div className="search-box">
                <Search size={16} />
                <input
                  aria-label="Netzwerk durchsuchen"
                  placeholder="Name, Firma, Position …"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setShown(PAGE);
                  }}
                />
                {search && (
                  <button
                    className="icon-button"
                    aria-label="Suche löschen"
                    onClick={() => setSearch("")}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <div className="network-filters">
                <select
                  aria-label="Ebene"
                  value={seniority}
                  onChange={(e) => setSeniority(e.target.value as Seniority | "all")}
                >
                  <option value="all">Alle Ebenen</option>
                  <option value="executive">Geschäftsführung / Partner</option>
                  <option value="senior">Führungskraft</option>
                  <option value="professional">Professional</option>
                  <option value="student">Student / Praktikant</option>
                </select>
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as Status | "all")}
                >
                  <option value="all">Jeder Status</option>
                  {Object.entries(statusLabels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Anrede"
                  value={anrede}
                  onChange={(e) => setAnrede(e.target.value as Anrede)}
                >
                  <option value="auto">Anrede automatisch</option>
                  <option value="sie">Immer Sie</option>
                  <option value="du">Immer du</option>
                </select>
              </div>
            </div>
            <p className="data-caption" style={{ padding: "10px 20px" }}>
              {rows.length} Treffer, sortiert nach Priorität. {result.notice}
            </p>
            <div className="network-list">
              {rows.slice(0, shown).map((r) => (
                <div className="network-row" key={r.id}>
                  <div className="network-person">
                    <strong>
                      {r.first_name} {r.last_name}
                    </strong>
                    <small>
                      {r.position || "Keine Position angegeben"}
                      {r.company && ` · ${r.company}`}
                    </small>
                    <div className="network-meta">
                      <Badge tone={sectorTone[r.sector]}>{r.sector_label}</Badge>
                      <Badge>{r.seniority_label}</Badge>
                    </div>
                  </div>
                  <div
                    className="network-score"
                    title={r.factors.map((f) => `${f.label}: +${f.points}`).join("\n")}
                  >
                    {r.score}
                    <small>Priorität</small>
                  </div>
                  <div className="network-actions">
                    <select
                      aria-label={`Status ${r.first_name} ${r.last_name}`}
                      value={statuses[r.id] || "open"}
                      onChange={(e) => setRowStatus(r.id, e.target.value as Status)}
                    >
                      {Object.entries(statusLabels).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <button
                      className="button primary small"
                      onClick={() => setSelected(r)}
                    >
                      Nachricht
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {rows.length > shown && (
              <div className="form-actions" style={{ padding: 15 }}>
                <button
                  className="button secondary"
                  onClick={() => setShown((v) => v + PAGE)}
                >
                  Weitere {Math.min(PAGE, rows.length - shown)} anzeigen
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {selected && (
        <MessageModal
          connection={selected}
          profile={profile}
          anrede={anrede}
          setAnrede={setAnrede}
          status={statuses[selected.id] || "open"}
          markContacted={() => setRowStatus(selected.id, "contacted")}
          notify={notify}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}

function MessageModal({
  connection,
  profile,
  anrede,
  setAnrede,
  status,
  markContacted,
  notify,
  onClose,
}: {
  connection: Connection;
  profile: Profile;
  anrede: Anrede;
  setAnrede: (a: Anrede) => void;
  status: Status;
  markContacted: () => void;
  notify: (s: string) => void;
  onClose: () => void;
}) {
  const drafts = buildDrafts(connection, profile, anrede);
  const [index, setIndex] = useState(0);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const draft = drafts[Math.min(index, drafts.length - 1)];
  const editKey = `${draft.key}.${usesDu(connection, anrede) ? "du" : "sie"}`;
  const text = edits[editKey] ?? draft.text;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      notify("Text kopiert. Jetzt im LinkedIn-Chat einfügen.");
    } catch {
      notify("Kopieren nicht möglich. Bitte Text markieren und kopieren.");
    }
  }

  return (
    <Modal
      title={`Nachricht an ${connection.first_name} ${connection.last_name}`}
      onClose={onClose}
      wide
    >
      <p className="muted" style={{ marginBottom: 12 }}>
        {connection.position || "Position unbekannt"}
        {connection.company && ` bei ${connection.company}`} ·{" "}
        {connection.sector_label}
      </p>
      <div className="variant-tabs" style={{ flexWrap: "wrap" }}>
        {drafts.map((d, i) => (
          <button
            key={d.key}
            className={`button ${i === index ? "primary" : "secondary"}`}
            onClick={() => setIndex(i)}
          >
            {d.label}
          </button>
        ))}
        <select
          aria-label="Anrede"
          value={anrede}
          onChange={(e) => setAnrede(e.target.value as Anrede)}
        >
          <option value="auto">Anrede automatisch</option>
          <option value="sie">Sie</option>
          <option value="du">du</option>
        </select>
      </div>
      <label>
        Text (anpassbar)
        <textarea
          rows={12}
          value={text}
          onChange={(e) => setEdits({ ...edits, [editKey]: e.target.value })}
        />
      </label>
      <p className="muted" style={{ margin: "8px 0 14px" }}>
        Tipp: Einen persönlichen Satz ergänzen (gemeinsame Uni, letzter Post),
        das erhöht die Antwortquote deutlich. Es wird nichts automatisch
        versendet.
      </p>
      <div className="form-actions">
        <button className="button primary" onClick={copy}>
          <Copy size={16} /> Text kopieren
        </button>
        {connection.linkedin_url && (
          <a
            className="button secondary"
            href={connection.linkedin_url}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={16} /> Profil öffnen
          </a>
        )}
        <button
          className="button secondary"
          disabled={status !== "open"}
          onClick={markContacted}
        >
          <Check size={16} />
          {status === "open" ? "Als angeschrieben markieren" : "Bereits bearbeitet"}
        </button>
      </div>
    </Modal>
  );
}
