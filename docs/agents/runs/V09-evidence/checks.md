# V09-Prüfnachweise

## Quellstandbindung

- Branch: `feature/recurrences_2`
- HEAD für die aufgeführten Prüfungen: `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`
- Arbeitsbaum dirty. Checks liefen auf uncommittierten Quellen. Die letzte Änderung an der echten E2E-Spezifikation (SPA-Kontowechsel via Router, nicht Full-Page-Navigation) wurde danach durch Typecheck erfasst. Die Mock-E2E-Suite verwendet diese `.real`-Spezifikation nicht.
- V09-Ausgangsdiff umfasst die im Run-Übergabestand benannten API-/Web-/Contract-/Scriptänderungen. Bereits bestehende D07- und Screenshot-Änderungen wurden nicht verändert.

## Erfolgreiche Prüfungen

| Prüfung | Ergebnis | Bezug |
| --- | --- | --- |
| `npm.cmd run contracts:generate` | PASS | OpenAPI/Contract-Generierung für V09 |
| `npm.cmd run check:contracts` | PASS, 53 Routen abgedeckt | Aktueller V09-Vertrag; benötigte freigegebene Ausführung wegen esbuild-Dateizugriff |
| `npm.cmd run test:contracts` | PASS, 50/50 | Availability-Flags und Vertragsregression |
| `npm.cmd run typecheck` | PASS | Erneut nach letzter E2E-Spezifikationsänderung abgeschlossen |
| `npm.cmd run lint` | PASS | V09-Änderungsstand vor letzter Änderung an der E2E-Spezifikation |
| `npm.cmd run format:check` | PASS | V09-Änderungsstand vor letzter Änderung an der E2E-Spezifikation; letzte Spezifikation mit Projekt-Prettier-Konfiguration formatiert |
| `npm.cmd run check:workspace` | PASS | V09-Änderungsstand vor letzter Änderung an der E2E-Spezifikation |
| `npm.cmd run test:api` | PASS, 55/55 | API-Unit einschließlich Feature-Flag-Regression |
| Angular Ensure-Service-Spec | PASS, 4/4 | Gezielter Test mit Playwright-Chromium-Binary als Chrome |
| `npm.cmd run build:web` | PASS | Angular-Webbuild; meldet Bundle-/SCSS-Budget, CommonJS- und fehlende optionale Stylesheet-Warnungen |
| `npm.cmd run e2e` | PASS, 183/183 | Mock-E2E; getrennt vom echten V09-Realbrowserlauf |
| `git diff --check` | nach Abschluss zu protokollieren | Whitespace-Prüfung des aktuellen Diffs |

## Blockierte / nicht ausgeführte Prüfungen

Docker-CLI war nicht im PATH und fehlte unter `C:\Program Files\Docker\Docker\resources\bin\docker.exe`. `node scripts/test-stack.mjs integration recurrence-v09.test.mjs` brach vor Teststart mit „Docker engine/Compose is unavailable“ ab; es wurde kein nativer Datenbank-Fallback verwendet.

Daher auf dem aktuellen V09-Stand nicht ausgeführt bzw. nicht nachgewiesen:

- `apps/api/tests/integration/recurrence-v09.test.mjs` im isolierten ReplicaSet
- `apps/web/tests/e2e/recurrence-entry.real.spec.ts` gegen echte API und Testdatenbank
- `npm run test:integration`
- `npm run e2e:real`
- `npm run quality:full` (darf die verpflichtenden Docker-/Realbrowsergruppen nicht überspringen)

V08s historischer 17/17-Vollgate-PASS ist kein V09-Beleg und wurde nicht umetikettiert oder überschrieben.

## Review

Unabhängiger Read-only-Schlussreview für V09 wurde angefragt. Ergebnis noch ausstehend. Bis dahin A-V09 ist nicht abgenommen; Q-V09 ist unvollständig. Kein Gesamt-PASS.

Der unabhängige Read-only-Schlussreview ist abgeschlossen: keine bestätigten Produkt-/Code-Findings. Er ändert den Abnahmestatus nicht, weil die isolierten Laufzeitprüfungen und das Vollgate fehlen. Bericht: [final-review.md](final-review.md).
