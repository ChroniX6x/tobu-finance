# V08 – finale Abnahmenachweise

Stand: 20.11.2026. Branch `feature/recurrences_2`, HEAD `2577ee2304df27c741e58ef696fc436ed6c7227a`, Arbeitsbaum dirty. V08 bleibt uncommittet. Keine Commits, Pushes, Merges, Deployments oder Git-History-Umschreibungen.

## A/Q-Status

- **A-V08=PASS.** Ein unabhängiger Read-only-Schlussreview des aktuellen Code-/Test-Diffs fand keine offenen Produktbefunde. Er bestätigt, dass asynchrone Formular-, Save-, Kategorie- und Master-Refresh-Abschlüsse an Konto-ID und Ladegeneration gebunden sind.
- **Q-V08=PASS.** `npm run quality:full` bestand alle 17/17 Prüfgruppen auf dem angegebenen HEAD mit `dirty=true`, Node `v24.13.1`. Start: `2026-11-20T18:36:53.957Z`; Ende: `2026-11-20T19:30:25.482Z`. Der Lauf war lokal, nicht CI.
- Damit ist V08 für den geprüften lokalen Dirty-Stand abgenommen. Es erfolgten weder Deployment noch Zugriff auf produktive Finanzdaten. STOP nach V08; keine Folgephase begonnen.

## Aktuelle V08-Nachweise

| Prüfung | Ergebnis | Nachweisumfang |
|---|---:|---|
| `node scripts/test-stack.mjs integration recurrence-create.test.mjs` | 4/4 PASS | Isolierte Mongo-ReplicaSet-/HTTP-/JWT-Prüfung: atomare/retry-sichere Anlage, privater Zahler und aktuelle Buchung, Skip/No-current, registrierter Member und Widerruf am Schreibzeitpunkt, keine Teilwrites bei Ablehnung. Lauf nach frischem API-Build. |
| `node scripts/test-stack.mjs browser recurrence-create.real.spec.ts` | 5/5 PASS einschließlich Auth-Setup | Kategorie-Schnellanlage mit Draft-Erhalt, Kontowechsel beim Formular, verzögerte Save- und Kategorie-Races zwischen Konto A/B sowie Monatswechsel mit frischer Kontomonatsprüfung. Alles gegen isolierte lokale Test-DB und echten Browser. |
| `npm run test:contracts` | 50/50 PASS | Einschließlich gemeinsamer Fälligkeitsfunktion. |
| `npm run typecheck` | PASS | API, Web, Specs und E2E-TypeScript. |
| `npm run lint` / `npm run format:check` | PASS / PASS | Repo-Quellregeln und konfigurierte Stilprüfung. |
| `npm run test:api` / `npm run test:web` | 55/55 / 36/36 PASS | API- und Angular-Unit-Suiten. |
| `npm run e2e` | 183/183 PASS | Mock-Browserregressionen. |
| `npm run test:replica` | 3/3 PASS | Reale isolierte ReplicaSet-/Backupprüfungen. |
| `npm run test:integration` | 231/231 PASS | Vollständige echte API-/Mongo-Integrationen. |
| `npm run e2e:real` | 37/37 PASS | Reale API-/Browserläufe einschließlich Auth-Setup und V08-Regressionen. |
| `npm run test:lifecycle`, `npm run package:artifact`, `npm run test:artifact` | PASS / PASS / PASS | Lifecycle-Verifikation, Paketierung und Start des kompilierten Produktionsartefakts. |
| `npm run quality:full` | 17/17 Prüfgruppen PASS | Offizieller Vollgate-Report unter [`test-results/quality.json`](../../../test-results/quality.json). |

## Befundauflösung

Der Erstreview hatte Kontowechsel-/Zielkonto-Risiko, duplizierte/veraltete Fälligkeitsentscheidung und fehlende V08-API-Nachweise festgestellt. Nach der Umsetzung deckte ein Folgereview verspätete Statusmutationen aus einem Save/Kategorie-Request des alten Kontos auf. Alle Befunde wurden gebündelt korrigiert und durch echte HTTP-/Browserregressionen abgesichert. Verlauf und fundstellenbezogene Reviews stehen in [final-review.md](final-review.md); der Kontrollpunkt mit zunächst fehlgeschlagenen Testfixtures und deren Ursache ist in [targeted-correction-checkpoint.md](targeted-correction-checkpoint.md) geschlossen.

Ein früher Monatswechsel-Browsertest schlug fehl, weil der Test den PrimeNG-Betrag als letztes Feld ausfüllte und den Wert vor Submit nicht aus dem Feld commitete; das Formularmodell zeigte daher `amount=null` und deaktivierte den Button korrekt. Der Test verlässt das Betragsfeld nun ausdrücklich und prüft den Save-Zustand. Die korrigierte Browser-Suite bestand 5/5. Es war kein Produktfix nötig.

## Gate-Bindung und erhaltene Dateien

`test-results/quality.json` bindet Gatebeginn/-ende, HEAD und Dirty-Status. Die vollständigen SHA-256-Werte des aktuellen Arbeitsbaums stehen in [final-source-hashes.json](final-source-hashes.json). Das Vollgate hat sieben bereits dirty P02-/P04-Screenshotdateien neu geschrieben; vor dem Lauf gesicherte Originalbytes wurden danach wiederhergestellt und einzeln verifiziert: [preserved-existing-evidence.json](preserved-existing-evidence.json). `docs/agents/runs/D07.md` und sonstige Nutzeränderungen blieben erhalten.

Der Build gab nicht blockierende Größen-, CommonJS- und Stylesheet-Warnungen aus. Die Gates bestanden; es wurde kein CI-, Deployment- oder Produktivdatenbanklauf behauptet.
