# V08 – Prozesscheckpoint nach gezielten Korrekturprüfungen

Date: 2026-11-20. Branch `feature/recurrences_2`; HEAD `2577ee2304df27c741e58ef696fc436ed6c7227a`. Die Reviewer-Findings sind bearbeitet, die Korrekturen und zusätzliche Tests sind uncommittet. Der unabhängige Erstreview bleibt für den davor geprüften Stand gültig; die neuen Änderungen benötigen nach Korrektur der Fixture und erfolgreichen Prüfungen einen aktualisierten Review.

Die aktuelle Dirty-Dateibindung dieses Checkpoints liegt im [SHA-256-Manifest](post-correction-checkpoint-hashes.json). `test-results/quality.json` darin ist der ältere Gatebericht vor diesen Korrekturen, kein Nachweis für den aktuellen Quellstand.

## Prüfungen nach der Korrektur

- `npm run test:contracts`: PASS, 50/50.
- `npm run typecheck`: Exit 0, API und Web einschließlich Specs und E2E-TS.
- `npm run lint`: PASS.
- `npm run format:check`: PASS.
- Erster isolierter `node scripts/test-stack.mjs integration recurrence-create.test.mjs`: **FAIL 3/4**. Die drei bisherigen Tests bestehen; der neue registrierte-Member-Fall scheitert beim Test-Fixture-Aufbau (`POST /api/members`, `USER_LINK_FORBIDDEN`). Es wurde noch kein V08-Request des neuen Falls ausgeführt.
- Zweiter Lauf desselben gezielten ReplicaSet-Suites nach Fixture-Korrektur: **FAIL 3/4**. Die drei bisherigen Tests bestehen; der neue Fall scheitert erneut im Setup (`POST /api/accounts/:id/members`, `MEMBER_NOT_ASSIGNABLE`), bevor der V08-Create-Request ausgeführt wird.

Die zwei Fehler gehören zur selben Ursache: Die Fixture versuchte, eine mit einem anderen Benutzer verknüpfte Member-Identität über den Owner-Mutationspfad in dessen Konto einzuhängen. Die API weist diese Zuweisung mit ihrer bestehenden Fremdidentitäts-/Sicherheitsregel korrekt zurück. Das ist kein nachgewiesener V08-Produktfehler und kein fehlgeschlagener V08-Create-Assert. Die übrigen neuen API-/Browserfälle sind noch nicht gezielt ausgeführt. `quality:full` wurde nach den V08-Änderungen nicht erneut gestartet; der frühere 17/17-Bericht gehört zu einem älteren Quellstand und gilt nicht als aktueller Q-PASS.

## Prozessentscheidung erforderlich

Gemäß `AGENTS.md`/P02-Retrospektive wird nach zwei erfolglosen Fixversuchen derselben Ursache vor einer weiteren kostspieligen Runde gestoppt.

**Empfehlung:** die Member-Sicherheits-API unverändert lassen und den V08-Integrationstest mit einem vollständig isolierten, direkten DB-Testfixture für den registrierten Benutzer, dessen Member-Dokument und die bestehende Accountmitgliedschaft einrichten. Danach nur das V08-API-File erneut ausführen. Direkte Fixture-Erzeugung über Mongo ist im Projekt für vorbestehende Mitgliedschaftszustände bereits etabliert (`account-time-zone.test.mjs:20`; `actor-context.test.mjs:528`). Erst bei erfolgreichem gezielten API-/Browser-/Typ-/Format-/Lint-Stand Reviewer erneut auf denselben Diff ansetzen; danach einmal `quality:full`.

**Alternative:** den registrierten-Member-Nachweis aus V08 entfernen und V08 mit der Lücke A=FAIL/Nachweis unvollständig übergeben. Das würde den bestätigten Reviewbedarf offen lassen und keinen V09-Start rechtfertigen.

Bis zur Entscheidung keine weitere Implementierungsschleife und keinen Teststart. Keine Commits, Git-Umschreibungen, Pushes oder externen Datenbankzugriffe.

## Nutzerentscheidung und Fortsetzung

Der Nutzer hat am 20.11.2026 die genaue Analyse/Fix-Variante freigegeben und ausdrücklich weitere Schleifen zu minimieren. Das Fixture wird deshalb nicht über den Owner-Mutationsendpunkt gebaut. Es erzeugt die Member-Identität mit dem authentifizierten Member-Account und fügt die vorbestehende Membership mit einem direkten `$push` in die isolierte ReplicaSet-DB ein, wie in `account-time-zone.test.mjs:20`. Danach wird derselbe reale HTTP/JWT-Create- und Widerrufstest einmal erneut ausgeführt. Keine Produkt-ACL-/Membership-API wird dafür verändert.

### Verifizierte Ursache des anschließenden 201-Tests

Das direkte Membership-Fixture war korrekt aufgebaut, aber der dritte gezielte Lauf startete gegen veraltete API-Buildartefakte. Der Teststarter `scripts/test-stack.mjs integration` startet `apps/api/dist/src/server.js` und baut die API nicht selbst. Nach den Quellenänderungen waren `npm run test:contracts` und der Root-Typecheck gelaufen, aber `npm run build:api` fehlte; der Typecheck verwendet `--noEmit`. Quell-/Buildprüfung bestätigt: `apps/api/src/routes/recurrence-mvp.ts` enthält `x-tobu-test-v08-revoke`, während `apps/api/dist/src/routes/recurrence-mvp.js` es nicht enthält; Source mtime 17:09:36, Dist mtime 15:04:53 am 20.11.2026. Daher blieb die Mitgliedschaft erhalten und der Member-Create wurde fälschlich als positiver Request beantwortet. Das ist kein Produktbefund und kein Fehler des direkten Testfixtures.

Korrektur des Ablaufs: API-Build explizit aktualisieren, den gezielten V08-API-Test einmal gegen genau dieses Buildartefakt starten, anschließend den gezielten Realbrowserlauf. Keine Wiederholung von Contract-, Typecheck-, Lint- oder Formatläufen, solange deren Quellen unverändert bleiben; diese Prüfungen haben nach den Produkt-/Testcodeänderungen bereits bestanden.

## Kontrollpunkt geschlossen – finale Ergebnisse 20.11.2026

Die freigegebene direkte DB-Fixture im isolierten lokalen Test-ReplicaSet bestand nach aktuellem API-Build **4/4**. Der gezielte Realbrowserlauf bestand nach Korrektur des Betragsfeld-Blur im Monatswechsel-Fixture sowie den Save-/Kategorie-Kontowechsel-Race-Korrekturen **5/5 einschließlich Auth-Setup**. Typecheck, Lint und Format bestanden; der aktuelle unabhängige Review bestätigte **A-V08=PASS**.

Danach lief genau ein aktualisiertes `npm run quality:full` auf HEAD `2577ee2304df27c741e58ef696fc436ed6c7227a`, Dirty-Status `true`, Node `v24.13.1`, von `2026-11-20T18:36:53.957Z` bis `2026-11-20T19:30:25.482Z`: **17/17 Prüfgruppen PASS**. Damit ist der alte Gatebericht aus dem früheren Kontrollpunkt historisch; der aktuelle Bericht unter `test-results/quality.json` ersetzt ihn. Der Prozesscheckpoint ist geschlossen; keine Commits und kein V09.
