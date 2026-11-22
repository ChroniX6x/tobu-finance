# V11 - Review-Befund und Cursor-Fix

**Stand:** Branch `feature/recurrences_2`, HEAD `1090b01353222e9ed3e33bd9244f40d98c3dd365`, Arbeitsbaum dirty. Keine Commits.

## Unabhaengiger Review

Der unabhaengige Review bestaetigte einen Low-Finding: lokale `historyPreviousCursor`-/`revisionsPreviousCursor`-Werte konnten nach Browser-Zurueck veraltet sein. Auf Seite 3 zeigte die URL nach Browser-Zurueck zwar Seite 2, die lokale Komponente hielt aber weiterhin den Cursor von Seite 2 als Vorgaenger und konnte dieselbe Seite nochmals oeffnen.

## Korrektur

- `RecurrenceHistorySchema` und `RecurrenceRevisionsSchema` fuehren jetzt `previousCursor`.
- Der API-Service berechnet ihn aus dem validierten Cursor-Offset und dem aktuellen Limit; Seite 1 hat `null`, Seite 3 verweist auf Seite 2.
- Die UI bezieht den vorherigen Cursor aus der Antwort der aktuell gerenderten URL-Seite. Lokale Cursorstacks sind entfernt.
- Contract-Beispiele, OpenAPI und ein vorhandener P03-Contract-Test wurden an die seit V11 registrierten GET-Routen angepasst. Der zuvor fehlgeschlagene Contract-Test war eine veraltete Erwartung, keine Schema-/Implementierungsabweichung.
- Der Mock-Browsertest prueft Seite 3 -> Browser-Zurueck zu Seite 2 -> UI-Zurueck zu Seite 1 fuer Verlauf und Versionen.

## Gezielte Nachweise

- `npm.cmd run check:contracts`: PASS, 57 Routen; Hostlauf erforderlich, Sandbox-esbuild meldete `Access is denied`.
- `npm.cmd run test:contracts`: PASS, 50/50. Der erste Lauf fand eine obsolete P03-Erwartung; diese wurde gezielt aktualisiert.
- `npm.cmd run test:integration -- recurrence-v11-detail.test.mjs`: PASS 1/1 im isolierten lokalen Docker-ReplicaSet; History und Revisions liefern auf Seite 3 den Cursor von Seite 2.
- `npm.cmd run e2e --workspace=@tobu/web -- tests/e2e/recurrence-list.spec.ts`: PASS 1/1 im Chromium-Mockbrowser; Browser-Zurueck und UI-Zurueck funktionieren in beiden Ansichten.
- `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run format:check`: PASS nach dem Cursor-Fix.

## Abschluss

- Unabhaengiger Re-Review: PASS. Der Low-Finding ist geschlossen; keine neuen bestaetigten Findings.
- `npm.cmd run quality:full`: PASS auf dem dokumentierten dirty Arbeitsbaum. Alle 17 Gate-Pruefungen bestanden, darunter Real-E2E 40/40, Integration 234/234, Lifecycle und Artifact.
- Gate-Metadaten: `test-results/quality.json`; HEAD `1090b01353222e9ed3e33bd9244f40d98c3dd365`, `dirty: true`, Node `v24.13.1`; Laufzeit 2026-11-22 20:26:00-21:31:35 UTC.
- Build-Warnungen zu Bundle-/Stylesheetbudgets, CommonJS-lodash und optionalem fehlendem Preloading-Stylesheet sind im V11-Run festgehalten; der Build und das Gate bestanden.
- Keine offenen V11-Code- oder Gate-Punkte. Manuelle Lifecycle-Zusatzchecks bleiben ausserhalb der automatischen Gate-Aussage.
