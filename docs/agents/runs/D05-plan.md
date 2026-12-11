# D05 – Plan für die sichere Speicherung der Buchungsvorlagen

**Implementierungs-GO erhalten:** Nutzer „ok go d05“. Nur D05 umsetzen und abnehmen, danach STOP. A-D05/Q-D05 zunächst NOT-RUN. Keine Commitfreigabe.

**Zwischenstand19.11.2026:** [D05-Run](D05.md), A/Q BLOCKED wegen fehlendem Docker. Lokale Umsetzung und55API-Units/Build/Lint/Format/Workspace geprüft; echte Migrations-/DB-/Tools-/Vollgate-Abnahme und Schlussreview offen. Bestehenden Plan zur Wiederaufnahme verwenden.

**Ausgang:** `feature/recurrences_2`, HEAD `d6e6fbb1bb2a29f7571707e23cf227844278925c`, Arbeitsbaum mit den uncommittierten D04-Dateien und Dokumentänderungen. [D04](D04.md) ist unabhängig mit A/Q PASS abgenommen. Diese Änderungen bleiben erhalten. P01 ist laut [P00](P00.md#p01-und-offene-folgepflichten) als erneute Implementierung N/A; S1/S2 wurden in [E03](E03.md) behoben und geprüft. Keine neue Commitfreigabe.

## Was D05 erreichen soll

Die bereits vereinbarten Datenstrukturen werden tatsächlich speicherbar: eine Vorlage mit aktueller Version, unveränderliche Konfigurationsstände und nur wirklich gespeicherte Monatsvorkommen. Beispiel: Eine Februarbuchung behält ihren ursprünglichen Betrag und ihre Quellversion, auch wenn die Vorlage im März geändert wird. Für eine rein virtuelle Aprilvorschau entsteht kein Datenbankeintrag.

Eindeutige Datenbankindizes verhindern doppelte Vorkommen und die gleichzeitige Zuordnung einer finanziellen Hauptbuchung zu mehreren Vorkommen. Bestehende Legacy-Vorlagen, Geldbeträge, Splits und Activity-Daten bleiben erhalten. D05 erzeugt noch keine Buchungen und schaltet keine neue Route frei.

## Vorgehen

1. **Verträge vollständig auf Speicherregeln abbilden:** Vorlage, Version, Vorkommen und Buchungsherkunft gemeinsam prüfen. Versionszähler und Konfigurationsnummer trennen; Quellversionen und deren IDs bleiben erhalten. Ein verworfener Stand bleibt als historischer Nachweis auflösbar; nur die vorgesehene Verwerfungsmarkierung ist kontrolliert veränderbar. Notiz, privater Zahler und fehlender Buchungstag gehören in den Snapshot. `generatedFrom` bleibt unveränderlich, `currentAssignment` beschreibt die aktuelle Zuordnung. Split-Kinder erhalten keine eigene Zuordnung.
2. **Additiv erweitern:** Geplant sind eigene neue Root-/Versions-/Vorkommensmodelle neben dem Legacy-Modell. Collectionnamen und genaue Validatoren vor Codebeginn im Architekturvertrag festhalten. Bestehendes `Transaction.recurrenceId` wird nicht umgedeutet; neue Herkunftsfelder bleiben bei Altbuchungen fehlend. Neue Strukturen werden streng validiert, bestehende nullable Legacy-Daten bleiben gültig. Keine Massen-Defaults oder geratenen Konvertierungen; Legacy-Übernahme gehört zu D06.
3. **Eine neue strukturelle Migration über den vorhandenen Runner:** vollständige Validatoren und benannte Indizes, lesende Vor-/Nachprüfungen und erkennbare Zwischenzustände je Schritt. Unique-Slot `(recurrenceId, occurrenceKey)`, eindeutige Revisionsnummer je Vorlage und partielle eindeutige Parent-Zuordnung; Accountbindung zusätzlich prüfen. Mongo-Indizes ersetzen keine accountbezogenen Referenzprüfungen im späteren transaktionalen Service.
4. **Zusammenhängend prüfen, dann abnehmen:** zunächst echte gezielte Schema-/Migrationsfälle und unabhängiger Vorabreview, danach ein vollständiger Abschlusslauf und unabhängiger Schlussreview. Befunde bündeln; den Prozesskontrollpunkt aus AGENTS.md vor weiteren kostspieligen Schleifen anwenden.

## Geplante Dateien

Neue Pfade sind Vorschläge, noch keine vorhandenen Implementierungen. Weitere notwendige Dateien werden vor ihrer Änderung hier ergänzt.

| Datei | Änderung und Grund |
| --- | --- |
| `apps/api/src/models/RecurrenceRoot.ts` | Neu: aktuelle Revision, Aktivstatus, getrennte Änderungs-/Revisionszähler; Legacy-Modell erhalten. |
| `apps/api/src/models/RecurrenceRevision.ts` | Neu: vollständiger historischer Snapshot mit Actor, Ordinal und Verwerfungsmarkierung. |
| `apps/api/src/models/RecurrenceOccurrence.ts` | Neu: eindeutiger Monatsslot, Quellrevision und Zustand generated/manualLinked/skipped/intentionallyReleased mit passender nullable Parentreferenz. |
| `apps/api/src/models/Transaction.ts` | Additive Herkunfts-/Zuordnungsfelder und passende partielle Indizes; bestehende Finanz-/Splitfelder erhalten. |
| `apps/api/src/database/migrations/20261118230623431-recurrence-persistence.ts` | Neue strukturelle Migration, über vorhandenen Generator erzeugt; keine historische Migration ändern. |
| `apps/api/src/models/recurrence-fields.ts` | Gemeinsame Mongoose-Teilstrukturen und Validierungsregeln ohne doppelte Felddefinitionen. |
| `apps/api/src/database/models.ts` | Neue Modelle im bestehenden Registry registrieren. |
| `apps/api/tests/unit/baseline.test.mjs` | Historischen Vergleich explizit um additive D05-Felder erweitern; Baseline unverändert. Neue Modelle separat vollständig prüfen. |
| `scripts/test-artifact.mjs` | Erwartete tatsächlich ausgeführte Migrationsliste um D05 erweitern; historische Kataloggrenzen in anderen Tests erhalten. |
| `apps/api/tests/integration/database.test.mjs` | Installationsprobe führt vor Ready-Erwartung ausdrücklich auch den neuen D05-Katalogschritt aus. |
| `apps/api/src/database/migration-catalog.ts` | Über `db:migration:manifest` erzeugtes Manifest mit neuer Migration synchronisieren. |
| `apps/api/tests/unit/recurrence-persistence.test.mjs` | Neu: Modell-/Snapshotregeln, zulässige Zustände und Indexdefinitionen. |
| `apps/api/tests/integration/recurrence-persistence-migration.test.mjs` | Neu: reale Validatoren/Indizes, Datenintegrität, Up/Down, Konkurrenz und Recovery. |
| `apps/api/tests/fixtures/recurrence-persistence-migration-child.mjs` | Geplant für kontrollierte Prozessabbrüche; vorhandene Migrationsfixtures wiederverwenden. Kein eigener Runner. |
| `docs/architecture/recurrence-contract.md` | Gewählte Speicherabbildung und Grenze zwischen DB-Constraints und späteren Serviceprüfungen dokumentieren. |
| `docs/database/migration-progress.md` | Tatsächlich implementierten Übergang, Rücknahmebedingungen und Recoverygrenzen eintragen. |
| `docs/agents/runs/D05.md`, `docs/agents/runs/D05-evidence/`, `docs/agents/token-plan.md` | Erst bei Umsetzung: Befehle/Exits, HEAD/Dirty/Quellhashes, Reviews und getrennten A-/Q-Status festhalten. |

Die bestehenden Shared-Contracts aus `packages/contracts/src/recurrence-mvp.ts` werden verwendet. Keine öffentliche Vertragsänderung oder Umbenennung ist eingeplant; REC-NAME-001 bleibt beim tatsächlichen Legacy-Ablöseslice fällig.

## Prüfungen und sichere Rücknahme

Vor teuren Läufen einmal die Wirkungskette **Modelle → Validatoren/Indizes → generischer Buchungswrite/Splits → Fixtures → historische Katalogziele → Setup/Artefakt** abgleichen. Neue Herkunftsfelder dürfen über vorhandene generische Requests nicht eingeschleust werden. Relevante H08-/E03-/E09-/P02-/P03-/P04-Belege gegen den tatsächlichen Diff prüfen; unveränderte erfolgreiche Prüfungen nicht als separate Wiederholung starten.

Gezielt gegen **isolierte lokale Replica-Testdatenbanken**: frische Baseline und bekannter Vorgänger ergeben denselben Zielstand; nullable Legacy-Dokumente sowie Finanz-/Referenz-BSON bleiben erhalten; doppelte Slots, Versionsnummern und Parentzuordnungen werden abgewiesen. Ungültige Zustandskombinationen, Fremdaccount-/Splitreferenzen und unveränderliche Herkunft separat prüfen. Historische Activity-Daten vor/nach Up/Down real aus Mongo zurücklesen und Validatoren/Indizes erhalten.

Echten Runner mit Plan/Status, Up/Down, Fehler-Injektion, Prozessabbruch, Konkurrenz, unklarem Ergebnis und Wiederaufnahme/Restore prüfen. Verifiziertes Tools-Backup außerhalb Git und DB-Volume; Writer und Tools vor Recovery stoppen, keine blinden Retries. Down nur nach nachweislich verlustfreier Vorprüfung. Bei inzwischen vorhandenen neuen Vorlagen/Buchungen oder geschützten Referenzen **vor Änderungen ablehnen und STOP**; kein historisches Backup über später entstandene Daten zurückspielen. Eine DATA-Migration ist derzeit nicht begründet; falls tatsächlich nötig, separat planen und atomar prüfen.

Pflichtabschluss: `npm run db:migration:manifest`, gezielte API-Unit-/Integrationstests und **`npm run quality:full` einschließlich `test:replica`, `test:integration` und Artefaktprüfung**. Bereits im Vollgate enthaltene erfolgreiche Prüfungen nicht grundlos separat wiederholen. Historische Screenshotnachweise wie in D04 schützen. IT-10/22/37/39 erhalten hier ausschließlich strukturelle Vorabnachweise, keinen vollständigen Fach-PASS.

**Konkretisiert:** Collections/Indizes und Down-Sperrbedingungen stehen im Architekturvertrag und neuen Migrationsentwurf; tatsächliche ID siehe Dateitabelle. **Offen:** Docker-/Tools-/Backupvoraussetzungen und reale isolierte Abnahme gemäß Run. Kein bekannter neuer Fachentscheid. Keine echte Bestandsmigration, UI, Ensure-Aktivierung, D06/D07, Commits, Push oder Deployment freigegeben.

**Quellen:** Original01 §§D05,21,25.D05,53–61 unter `C:/Users/hoffm/Documents/DevProjects/tobu-finance-agent-docs/`; SHA256 weiterhin `f92fd310aad93b6c17520c3f149bedcb09e14a8cbc6fbb1f4cc520ca7e18c2ca`. P03-Vertrag und D04-Abnahme sowie DB-Handover, Migrationserstellung/-architektur und strukturelle Betriebsanleitung ergänzen diese Planung; vor Implementierung relevante Normverweise gezielt vervollständigen.

**STOP nach D05-Abnahme beziehungsweise dokumentiertem Blocker; keine Folgephase freigegeben.**
