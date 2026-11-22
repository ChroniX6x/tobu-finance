# V10 – Prüfbelege

## Laufkontext

- Branch: `feature/recurrences_2`
- HEAD: `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`
- Dirty: ja; es wurden keine Commits erstellt. Die Prüfungen liefen gegen den jeweiligen lokalen Arbeitsbaum mit uncommittierten Änderungen. Bestehende Änderungen aus V09, D07, P02 und P04 wurden erhalten.
- Testdaten: Mock-Playwright und Angular-Unit-Tests; keine vorhandene Finanzdatenbank oder ein externes System wurde verwendet.

## Aktuelle erfolgreiche Prüfungen

| Prüfung | Ergebnis | Einordnung |
| --- | --- | --- |
| `npm.cmd run build:web` | PASS | Nach UI-/SCSS-Korrektur. Die neue `recurrence-list.component.scss`-Budgetwarnung ist beseitigt. Bestehende Warnungen: Initial-Bundle 1,53 MB, `month-view.scss` 5,80 kB, CommonJS `lodash` und optionales Stylesheet `C:\layout\styles\preloading.css`. |
| `npm.cmd run typecheck` | PASS | API-, Web-App-, Spec- und E2E-TypeScript. |
| `npm.cmd run lint` | PASS | Source-Safety-Regeln und ESLint/TypeScript-Regeln. |
| `npm.cmd run format:check` | PASS | Repository-eigene Prettier-Prüfung. |
| `npm.cmd run test:web` | PASS, 43/43 | Einschließlich neuer isolierter Filter-/Selector-Spezifikation. |
| `npm.cmd run e2e` | PASS, 184/184 | Vollständiger Chromium-Mocklauf; `/api`-Aufrufe sind abgefangen. Der V10-Flow prüft ungültige URL-Filter und Erholung, Filterchip, Zeilenaktion/Detailbereich und Rückkehr vom Erstellungsformular. |
| `npm exec --workspace=@tobu/web -- playwright test tests/e2e/recurrence-list.spec.ts --project=chromium --workers=1` | PASS, 1/1 | Gezielter V10-Mocklauf nach Korrektur des nativen `<summary>`-Locators. Später auch im vollständigen 184er-Lauf enthalten. |

## Unverändert erfolgreiche API-/Contract-Prüfungen

Im vorangegangenen V10-Prüfbündel bestanden `npm run check:workspace`, `npm run check:contracts` (54 Routen), `npm run test:contracts` (50/50) und `npm run test:api` (55/55). Seitdem wurden nur die Vorlagenlisten-UI, ihr Stylesheet, die Browser-Assertion und ihre isolierte Web-Spezifikation verändert; API-, Contract- und Fixture-Dateien blieben unverändert. Diese Ergebnisse sind frühere Prüfungen desselben Branch-/HEAD-Kontexts, keine nachträglich erneut ausgeführten Läufe.

## Fortsetzung der Integration-Nacharbeit – 2026-11-21

Prüfstand weiterhin Branch `feature/recurrences_2`, HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`, dirty. Keine Commits oder Eingriffe an bestehendem Testcontainer.

- `format:check`, `lint`, `typecheck` und `test:tooling` bestanden nach den Runner-/Fixtureänderungen; Tooling: 14/14.
- Gezielter Docker-Teststack für V09/V10: V09 bestand 1/1. V10 deckte nach Behebung des Unique-Index-Fixturefehlers eine zweite falsche Erwartung auf: `preset` ist standardmäßig `active`; bei drei aktiven plus einer inaktiven Vorlage ist `totalCount` daher 3. Die Assertion wurde auf den dokumentierten Vertragsdefault korrigiert.
- Erneuter gezielter V10-Integrationstest bestand 1/1 (real HTTP/ReplicaSet, 41,4 s); zugehörige Formatprüfung bestand.
- `scripts/test-stack.mjs` führt Integrationsdateien nun standardmäßig seriell (`--test-concurrency=1`) aus, weil sie dieselbe temporäre Datenbank teilen und einzelne Tests diese zurücksetzen. Die erste Integrationvollausführung hatte parallel laufende, datenbankdestruktive Testdateien; dies ist ein belegter Isolationsrisikofaktor, aber noch keine vollständige Erklärung für sämtliche früheren Timeout-/Restorefehler.
- Der vollständige `quality:full`-Lauf mit diesem seriellen Standard steht noch aus. Frühere 20 Fehler/10 Abbrüche bleiben historischer Fehlversuch und werden durch die gezielten PASS-Ergebnisse nicht überschrieben.

## Zweiter Full-Gate-Lauf – Prozesscheckpoint 2026-11-21

Der Lauf `npm.cmd run quality:full` wurde am 2026-11-21T22:04:05Z gestartet und endete um 22:11:33Z mit Fehler bei `e2e`. Workspace, Format, Lint, Typecheck, Contract-Check/-Tests (50/50), Build, Tooling (14/14), API (55/55) und Web (43/43) bestanden. Der Mock-E2E-Lauf bestand 183/184: `apps/web/tests/e2e/account-overview.spec.ts` meldete bei „marks unpaid member with clock icon“ `SyntaxError: Unexpected end of JSON input`; anschließend wurde `.pi-clock` für Tobi nicht gefunden. Die Ursache ist noch nicht bestimmt.

`test:replica`, `test:integration`, `e2e:real`, Lifecycle sowie Package-/Artifact-Tests wurden deshalb nicht ausgeführt. `test-results/quality.json` ist der aktuelle maschinenlesbare Beleg für HEAD/Dirty-Status und Prüfreihenfolge. Details zum geforderten Prozesscheckpoint und zum empfohlenen gezielten nächsten Schritt: [full-gate-checkpoint-2026-11-21.md](full-gate-checkpoint-2026-11-21.md).

### Gezielt fortgesetzt nach Nutzerentscheidung

Der vorhandene Playwright-Trace wurde ausgewertet: Der Request-Verlauf enthält HTTP 200 für Refresh und Recurrence-Availability, aber keinen Overview-Request; die Seite blieb beim leeren Defaultzustand. Der Fehlerursprung ließ sich daraus nicht abschließend bestimmen. Ein einzelner Wiederholungstest `account-overview.spec.ts -g "marks unpaid member with clock icon" --workers=1` bestand 1/1 (26,6 s inklusive Webserverstart, eigentliche Prüfung 5,6 s) mit `DEBUG=pw:api`. Damit ist der frühere Fehler nicht reproduziert; es wurde kein Produkt-/Testcode geändert. Ein vorausgehender Sandbox-Start wurde wegen Dateizugriffsfehlern vor Testbeginn abgebrochen und zählt nicht als Testergebnis.

Als nächster Schritt ist genau ein `quality:full` vorgesehen, das den vollständigen E2E-Lauf und bei dessen Erfolg auch die zuvor nicht erreichten Replica-, Integrations-, Realbrowser-, Lifecycle- und Artifact-Prüfungen umfasst. Ein separater voller E2E-Lauf würde diese E2E-Suite unmittelbar danach im Full-Gate unnötig wiederholen.

## Dritter Full-Gate-Lauf – Prozesscheckpoint 2026-11-22

`quality:full` lief vom 2026-11-21T22:41:11Z bis 23:35:27Z gegen Branch `feature/recurrences_2`, HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`, dirty. Workspace, Format, Lint, Typecheck, Contracts, Build, Tooling, API, Web, Mock-E2E 184/184, Replica 3/3 und Integration 233/233 bestanden. `e2e:real` bestand 34/39; fünf Testassertions in E06-Activity (2 Viewports), V08 create-route, V09 entry und V10 list schlugen fehl. Die konkreten Fehler und die Einordnung als stale Assertion statt bestätigtem Produktfehler stehen in [full-gate-checkpoint-2026-11-22.md](full-gate-checkpoint-2026-11-22.md). Lifecycle und Package-/Artifact-Prüfungen wurden nicht gestartet. A-/Q-Status bleibt **nicht PASS**.

Der empfohlene Korrektur- und Prüfplan liegt in [real-e2e-remediation-plan.md](real-e2e-remediation-plan.md). Nach diesem Checkpoint wurde noch kein Code geändert und kein Test gestartet.

## Nicht ausgeführt / offen

- `quality:full` lief am `2026-11-21T20:56:31Z` gegen HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`, `dirty: true`, Node `v24.13.1`. Der vom Gate erzeugte `test-results/quality.json` enthält die Zuordnung zum exakten Dirty-Stand.
- Im Full-Gate bestanden `check:workspace`, Format, Lint, Typecheck, Contract-Check/-Tests, Build, Tooling, API-Unittests, Web-Unittests, Mock-E2E und ReplicaSet-Tests. Der Mock-E2E-Lauf bestand 184/184; `test:replica` bestand 3/3.
- `test:integration` schlug fehl: Node-Testreport 218 Tests, 188 bestanden, 20 fehlgeschlagen, 10 abgebrochen, Laufzeit ca. 1049 s. Viele Timeout-/Verbindungsfehler betrafen `account-access`, P04-/E04-Migrationen, `api`, `calendar-audit`, `database`, `p03-contract-gate` und `recurrence-activity-migration`; außerdem meldeten Migrationsprüfungen „Source changed during restore verification“. Diese Ursachen sind nicht als Parallelitätsfehler bestätigt.
- Bestätigter V10-Fixturefehler: `recurrence-v10-list.test.mjs` fügt bei Zeile 90 eine zweite Transaction mit demselben `currentAssignment` (`recurrenceId` + `occurrenceKey`) wie eine bereits vorhandene Transaction ein. Der produktive Unique-Index `transaction_recurrence_assignment` weist dies mit `E11000` zurück. Der Testfall muss einen gültigen, nicht belegten Assignment-Slot ohne passende Occurrence verwenden, wenn er einen verwaisten Link simulieren soll.
- Weiterer V09-Befund: `recurrence-v09.test.mjs` erwartet in der rohen BSON-Eventfixture für `trigger.initiatedByUserId` ein `ObjectId`; das gespeicherte Ergebnis ist eine validierte Hex-String-ID. Ob hier Testassertion oder BSON-Vertrag zu korrigieren ist, ist anhand der Quelle noch gegenzuprüfen.
- `e2e:real`, Lifecycle- und Artefaktprüfungen wurden nicht mehr ausgeführt, weil der sequenzielle `quality:full`-Runner nach dem Fehler von `test:integration` stoppte.
- Der E06-Real-Integrationstest führte einen 10k-Datensatz-/Explain-Check durch; ein eigenständiger Performancevergleich der V10-Vorlagenliste mit größerer Vorlagenmenge bleibt offen.
- Docker war im Agent-Sandbox-PATH zunächst nicht sichtbar. Mit bestätigtem User-Installationspfad war Docker Desktop 4.96.1/Engine 29.9.2 erreichbar. Nach dem Lauf war nur ein bereits 27 Stunden laufender Container `tobu-test-79c33728-8395-4578-96e0-d484e105ec49` mit Label `tobu.test=true` vorhanden; er wurde nicht durch diesen Lauf erstellt und nicht angefasst.

Damit bleiben A-V10 und Q-V10 **nicht PASS**. V10-Mock-/Unit-/Build-Teile sind belegt; der Real-API-Test scheiterte an einer bestätigten ungültigen Fixture. Frühere fehlgeschlagene Diagnoseversuche (veralteter Angular-Prebundle, erster Locator und zunächst unvollständiges ActivatedRoute-Testdouble) sind aufgeklärt und keine aktuellen PASS-Belege.

## Realbrowser-Assertion-Nacharbeit – 2026-11-22

- Vier stale Assertions gebündelt korrigiert; gezielter isolierter Realbrowserlauf: 10/10 PASS. Direktes ESLint und Prettier mit `apps/web/package.json` bestanden.
- Der anschließende vollständige `quality:full`-Lauf stoppte vor weiteren Gates bei `format:check`; siehe `test-results/quality.json`.
- Diagnose zum damaligen Gate-Stopp: Der Repo-Checker rief `prettier.resolveConfig` ohne `{ editorconfig: true }` auf. Die CLI berücksichtigt `.editorconfig`. Der darauf folgende Sammellauf und Abschlussstatus sind im nächsten Abschnitt dokumentiert.

## Abschließender Full-Gate-Lauf – 2026-11-22

- Geprüfter Stand: Branch `feature/recurrences_2`, HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`, dirty=true, Node `v24.13.1`. Keine Commits.
- Der Checker wurde auf `prettier.resolveConfig(path, { editorconfig: true })` korrigiert. Das Format-Gate meldete dadurch insgesamt 99 geänderte/neue Web-Dateien. Diese wurden gemeinsam mit Prettier formatiert; `format:check` und `lint` bestanden danach.
- Ein vollständiger `quality:full`-Lauf lief von `2026-11-22T00:56:11.215Z` bis `2026-11-22T01:53:28.821Z` durch und bestand alle 17 Schritte: Workspace, Format, Lint, Typecheck, Contract-Check, Contract-Tests 50/50, Build, Tooling 14/14, API, Web 43/43, Mock-E2E 184/184, Replica 3/3, Integration 233/233, Realbrowser 39/39, Lifecycle, Package-Artefakt und Artifact-Verifikation.
- Die vorherigen 34/39 Realbrowser sowie Format-Gate-Fehlschläge sind historische Fehlversuche und durch den aktuellen vollständigen PASS ersetzt, nicht gelöscht. Maschinenbeleg: `test-results/quality.json` (gleicher HEAD, dirty=true).
- Die Korrekturen änderten ausschließlich E2E-Assertions und Formatierung; Produktverhalten blieb unverändert. Damit sind A-V10 und Q-V10 PASS. Kein Commit und kein Phasenübergang.
