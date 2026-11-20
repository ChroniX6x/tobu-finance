# D07 – Prozesscheckpoint nach `quality:full`

**Branch / geprüfter HEAD:** `feature/recurrences_2` / `e456a2488c7cb2c9ca9c05c1ccfb78662ab72be2`  
**Dirty:** ja; uncommittierte D07-Änderungen, Tests liefen ausdrücklich auf diesem Dirty-Stand. `test-results/quality.json` bestätigt `dirty=true`, `full=true`, Node `v24.13.1`.  
**Laufzeit:** `2026-11-19T22:35:26.950Z` bis `2026-11-19T23:01:23.399Z` laut [quality.json](../../../../test-results/quality.json). `quality:full` Exit 1; nur `test:integration` fehlgeschlagen.

## Gate-Ergebnis

Vor dem Integrationsteil bestanden: Workspace, Format, Lint, Typecheck, Contracts/OpenAPI, Contracttests 49/49, API-Build, Toolingtests 14/14, API-Unit 55/55, Web-Unit 36/36, E2E 183/183 und Replica-Tests 3/3.

`test:integration` endete mit **221 Tests, 184 bestanden, 26 fehlgeschlagen, 11 abgebrochen** in ca. 992 s. D07 besteht im Vollgate: Ensure/Idempotenz/LostReply, Throw-Rollback, echter Root-Teilfehler, beide Autoritätsproben, echter Prozessabbruch und P04-/Root-/Skip-/Release-Race. Die vorangehende isolierte P03-Fail-Closed-Probe bestand ebenfalls separat; im Vollgate traten Timeout/Setupfehler auf.

Beobachtete Integrationsfehlergruppen:

- `account-access.test.mjs` lief in den 300-s-Timeout; danach folgten `ECONNREFUSED`-Fehler zu dessen lokalen API-Ports.
- `p02-historical-regression.test.mjs` lief in den 240-s-Timeout.
- `p03-contract-gate.test.mjs` lief in den 180-s-Timeout; Ausgabe enthielt `Migration command failed [unknown] [phase=prepare]`.
- `api.test.mjs`, `calendar-audit.test.mjs` und `database.test.mjs` liefen in Timeout-/Setupfehler; Folgeproben wurden abgebrochen oder meldeten `Database not initialized or incompatible`.
- Weitere einzelne Fehlschläge traten in P04-Tools-Restore und E04-Prozess-/Commit-Reply-Proben auf. Andere P04-, E03/E05/E07/E08-, E04/E06-, P02-, D05- und D07-Suites bestanden.

Das ist kein bestätigter einzelner Produktfehler. Ein plausibler Infrastrukturkandidat ist Testressourcenkonkurrenz: `scripts/test-stack.mjs` lässt die Integration-Dateien standardmäßig mit Node-Defaultparallelität laufen; nur `TOBU_INTEGRATION_CONCURRENCY` setzt ein explizites `--test-concurrency`. Der zeitliche Zusammenhang zwischen mehreren 120–300-s-Timeouts, späteren `ECONNREFUSED`/DB-Setupfehlern und vielen zeitgleichen Docker-/Node-Prozessen stützt diese Vermutung, beweist sie aber nicht. Keine Tests wurden abgeschwächt oder übersprungen.

## Nächster Schritt nach Prozessentscheidung

Empfehlung: einen vollständigen `quality:full`-Lauf mit unverändertem Testumfang und `TOBU_INTEGRATION_CONCURRENCY=1` ausführen, damit die ReplicaSet-Dateien nacheinander statt mit Defaultparallelität laufen. Das kann länger dauern; es beseitigt weder einen reproduzierbaren Einzeltestfehler noch eine andere Infrastrukturursache. Vorher keine Codekorrektur auf Basis dieses Gate-Logs ableiten.

Alternative: D07 hier mit `A-D07=NOT-RUN`, `Q-D07=NOT-RUN` und den bereits bestandenen gezielten D07-/P03-Nachweisen übergeben; kein Schlussreview-PASS.

Kein Commit, Push, Merge oder Deployment. Der unabhängige Schlussreview steht bis zum erfolgreichen finalen Gate noch aus.

## Wiederholung nach Nutzerfreigabe: serieller Vollgate-Lauf

Der Nutzer genehmigte einen vollständigen Wiederholungslauf mit `TOBU_INTEGRATION_CONCURRENCY=1`, um die im ersten Lauf beobachtete Testressourcenkonkurrenz zu prüfen. Zwischen den beiden Vollgate-Läufen wurde kein Code geändert.

- Branch / HEAD: `feature/recurrences_2` / `e456a2488c7cb2c9ca9c05c1ccfb78662ab72be2`
- Arbeitsbaum: dirty; uncommittierte D07-Änderungen blieben erhalten. `test-results/quality.json` bindet den Lauf an denselben HEAD, `dirty=true`, Node `v24.13.1`, `full=true`.
- Start / Ende laut `quality.json`: `2026-11-19T23:35:01.195Z` bis `2026-11-20T00:23:36.094Z`.
- Befehl: `$env:TOBU_INTEGRATION_CONCURRENCY='1'; npm.cmd run quality:full`.
- Ergebnis: Exit 0; alle 17 Gate-Schritte bestanden: Workspace, Format, Lint, Typecheck, Contractcheck/-tests, Build, Tooling, API, Web, E2E, Replica, Integration, Real-E2E, Lifecycle, Artifact-Paket und Artifact-Test.
- Sichtbare Detailresultate: Contracts 49/49, Tooling 14/14, API 55/55, Web 36/36, E2E 183/183, Replica 3/3, Integration 227/227 und Real-E2E 33/33.
- Lifecycle meldete `LIFECYCLE VERIFICATION PASSED`; Artifact-Test meldete `ARTIFACT VERIFICATION PASSED` und `GATE 5 AUTOMATED VERIFICATION PASSED`.

Die serielle Wiederholung bestand ohne Codekorrektur. Zusammen mit den zuvor dokumentierten Integrations-Timeouts stützt das die Diagnose, dass die frühere Gate-Störung durch Ressourcenkonkurrenz/Parallelität verursacht wurde. Es ist kein isolierter Beweis für die Ursache jedes einzelnen Fehlers.

**Aussagegrenze:** Der Lifecycle-Runner selbst nennt zusätzliche manuelle Checks (Terminal Ctrl+C, API/Web-Hot-Reload, VS Code-Debug und Persistenz einer UI-Buchung); diese wurden durch `quality:full` nicht durchgeführt. Der Gate-PASS bezieht sich auf die automatisierten Prüfungen. Keine CI-Ausführung.

**Keine Commits, kein Push, Merge oder Deployment.** Der unabhängige Read-only-Schlussreview des finalen Dirty-Diffs steht noch aus; bis dahin wird A-D07 nicht als PASS ausgewiesen.

## Schlussreview und Abschlussstatus

Der unabhängige Read-only-Schlussreview bestätigte keine offenen Findings; A-D07 ist im vereinbarten Service-/Testadapter-Scope PASS, F1–F6 sind geschlossen. Q-D07 ist durch den unabhängigen Reviewer anhand des offiziellen Reports als PASS bestätigt. Details und Beleggrenzen: [final-review.md](final-review.md). Der Runner lieferte keinen archivierten Rohlog; der SHA-256-Manifest wurde nach Gateende erstellt. Keine CI-Ausführung.
