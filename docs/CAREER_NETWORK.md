# Karriere-Netzwerk

Persönliches Werkzeug: die eigenen LinkedIn-Kontakte nach Arbeitgeber, Branche und Ebene
sortieren und für eine Praktikums- oder Werkstudentensuche passende Nachrichten
vorbereiten. Navigation: **Karriere → Mein Netzwerk** (`/network`).

## Ablauf

1. Auf LinkedIn unter *Einstellungen → Datenschutz → Kopie Ihrer Daten abrufen* nur
   **Kontakte** anfordern. Die ZIP kommt meist nach wenigen Minuten per E-Mail.
2. ZIP oder `Connections.csv` hochladen. Erkannt werden die Notes-Kopfzeilen des
   Originalexports, deutsche Spaltennamen, Komma/Semikolon/Tab sowie UTF-8 und
   Windows-1252 (nach dem Speichern in Excel).
3. Einmal „Über dich“ ausfüllen. Fehlende Angaben erscheinen als `[Platzhalter]`,
   nie als erfundene Fakten.
4. Liste nach Priorität abarbeiten: Nachricht wählen, kopieren, im LinkedIn-Chat
   einfügen, Status setzen. Export als Excel-taugliche CSV möglich.

## Regeln und Grenzen

- **Kein Scraping, kein Versand.** Quelle ist nur der offizielle Datenexport des
  Nutzers; ProspectOS sendet nichts an LinkedIn.
- **Nichts in der Datenbank.** `POST /v1/workspaces/{ws}/network/analyze` wertet die
  Datei im Speicher aus und gibt das Ergebnis zurück. Im Verlauf steht nur die Anzahl.
  Ergebnis, Status und Profil liegen im `localStorage` des Browsers (pro Gerät).
- **Deterministisch, ohne KI-Kosten.** Branche und Ebene kommen aus Regeln in
  `services/api/app/network.py` (erst Markennamen, dann generische Begriffe, starke
  Finanzrollen wie „Private Banker“ oder „M&A“ übersteuern Universalbanken). Texte
  kommen aus Vorlagen in `apps/web/lib/network.ts`.
- **Anrede:** automatisch „du“ für Studierende/Praktikanten, sonst „Sie“; umstellbar.
- **Priorität (0–100):** Zielbranche + Ebene + wie frisch die Vernetzung ist. Faktoren
  stehen im Tooltip der Zahl.
- Der Export enthält keinen Standort; die Region kann daher nicht gefiltert werden.

## Tests

- `services/api/tests/test_network.py`: Klassifikation, Datumsformate, Originalexport,
  ZIP, Excel/Semikolon/cp1252, Fehlerfälle, Mandantentrennung, CSRF, >256 KB Upload.
- `apps/web/tests/network.test.ts`: Anrede, Reihenfolge der Varianten, Platzhalter,
  keine Gedankenstriche, CSV ohne Formel-Injektion.
- `apps/web/tests/e2e/career-network.spec.ts`: Upload bis Status-Speicherung.
