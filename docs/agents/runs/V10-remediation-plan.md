# V10-Full-Gate-Nacharbeit – kurzer Plan

## Befund und Ziel

Der erste `quality:full`-Lauf bestand alle Prüfschritte bis `test:integration`; dort meldete Node 188 Pass, 20 Fehler und 10 Abbrüche. Dieser Lauf ist in `V10-evidence/checks.md` festgehalten. Ziel ist, bestätigte V10-/V09-Fixturedefekte gebündelt zu korrigieren und die breite Fehlergruppe ohne erneutes vollständiges Gate einzugrenzen.

## Geplante Schritte und Dateien

1. `apps/api/tests/integration/recurrence-v10-list.test.mjs`: die zweite `currentAssignment`-Belegung durch eine gültige, nicht belegte Slot-Referenz ersetzen, damit der Test einen verwaisten Link abbildet, ohne den produktiven Unique-Index zu verletzen.
2. `apps/api/tests/integration/recurrence-v09.test.mjs`: rohe BSON-Assertion an den geprüften Contract-/Writer-Typ angleichen (Hex-String-ID), sofern der Quellenabgleich dies bestätigt.
3. `scripts/test-stack.mjs`: die Integrationsdateien teilen sich nachweislich eine temporäre Datenbank, während einzelne Suites diese zurücksetzen. Deshalb wird der sichere Standard auf serielle Dateiausführung gesetzt; explizite höhere Parallelität bleibt für gezielte isolierte Diagnose verfügbar. Keine Änderung an Timeoutwerten oder Gates zum Verdecken von Problemen.
4. `docs/agents/runs/V10-evidence/checks.md`, `final-review.md` und `checkpoint-2026-11-21.md` mit den gezielten Ergebnissen ergänzen.

## Prüfungen

- Vor Code: vollständige Quellen-/Fixtureprüfung und Zuordnung der 20 Fehler nach Produktfehler, ungültige Fixture, Testisolation und echter Infrastrukturfehler.
- Nach gebündelten Änderungen: `typecheck`, `lint`, `format:check`; die betroffenen Integrationsdateien einzeln oder mit `TOBU_INTEGRATION_CONCURRENCY=1` gegen die ausschließlich vom Test-Stack erzeugte temporäre MongoDB.
- Erst nach grünen gezielten Wiederholungen und klarer Zuordnung der Timeoutgruppe genau einen weiteren `quality:full`-Lauf ausführen. Bei erneutem Timeout ohne neue Diagnose Prozesscheckpoint statt weiterer Blindwiederholung.

## Ergänzung nach dem E2E-Prozesscheckpoint

- Vorhandenes `apps/web/test-results/account-overview-Account-o-b8bb2-paid-member-with-clock-icon-chromium/trace.zip` auswerten: Fehlerkontext zeigt den leeren Account-Shell-Default; Netzwerkspur enthält nur `/api/auth/refresh` und `/api/accounts/:id/recurrence-availability`, aber keinen Request für `/overview`. Damit ist die fehlende Datenladung belegt, ihre Ursache aber noch offen.
- Genau `account-overview.spec.ts` mit `-g "marks unpaid member with clock icon"`, `--workers=1` und Playwright-API-Logs ausführen. Bei erneutem Fehler Trace/Netzwerkantwort/Browserfehler zuordnen; bei PASS einmalig als nicht reproduziert dokumentieren. Keine E2E-Vollsuite oder Full-Gate-Wiederholung ohne diese Diagnose.
- Der gezielte Test bestand 1/1; ein separater voller E2E-Lauf würde die Suite unmittelbar danach im Full-Gate wiederholen. Deshalb jetzt genau einen `quality:full`-Lauf starten. Bei Fehler die nächste Schleife am bestätigten Befund ausrichten und vor weiteren teuren Läufen den Prozesscheckpoint beachten.

Keine Commits, kein Zugriff auf Entwicklungs-/Finanzdaten, keine Abschwächung oder Auslassung von Pflichtprüfungen. Kein Phasenübergang.
