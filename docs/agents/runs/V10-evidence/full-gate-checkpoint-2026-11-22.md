# Full-Gate-Prozesscheckpoint – 2026-11-22

## Geprüfter Stand

- Branch `feature/recurrences_2`; HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`; Dirty-Arbeitsbaum; keine Commits.
- `quality:full` lief gegen genau diesen HEAD mit `dirty: true` vom 2026-11-21T22:41:11Z bis 23:35:27Z. Der maschinenlesbare Lauf ist `test-results/quality.json`.
- Alle Schritte bis einschließlich `test:integration` bestanden; Integration: 233/233, Replica: 3/3, Mock-E2E: 184/184.
- `e2e:real` endete mit 34/39 PASS und fünf fehlgeschlagenen Assertions. `test:lifecycle`, `package:artifact` und `test:artifact` wurden danach nicht gestartet.

## Befunde der fünf Realbrowserfehler

Alle fünf Fehler sind in vorhandenen Playwright-Fehlerkontexten belegt. Bislang ist kein Produktfehler durch diese Befunde bestätigt:

1. `activity.real.spec.ts`, 1280 und 390 px: der outsider-Request liefert erwartungsgemäß 404; die Assertion `getByRole('alert')` ist seit dem zusätzlichen Account-entry-Hinweis mehrdeutig. Der erwartete Activity-Fehler ist ein zweiter Alert.
2. `recurrence-create.real.spec.ts`: der Request-Mitschnitt filtert mit `url.includes('/recurrences')` und erfasst daher auch `/recurrences/ensure-current`. Die zwei eigentlichen Create-Requests für die absichtlich in A und anschließend B angelegten Vorlagen gehören zu den erwarteten Konten; der Filter ist zu weit.
3. `recurrence-entry.real.spec.ts`: die persistierte Event-ID `trigger.initiatedByUserId` ist ein String gemäß Contract/Writer; die Testassertion erwartet noch ein BSON-ObjectId.
4. `recurrence-list.real.spec.ts`: nach der Vorlagenerstellung existieren ein Header-Schließen- und ein Footer-Abbrechen-Button. `getByRole('button', { name: 'Abbrechen' })` ist nicht eindeutig; die Rückkehraktion muss auf den Footer begrenzt werden.

## Empfohlener Ablauf

Die vier Testassertionen gemeinsam korrigieren, ohne Anwendungscode zu ändern. Danach Format/Lint gezielt prüfen und nur die vier betroffenen Realbrowser-Testdateien mit dem isolierten `test-stack.mjs browser` ausführen. Bei vier grünen Testdateien genau einen weiteren `quality:full`-Lauf starten; bei einem erneuten Zieltestfehler vor jeder weiteren Schleife erneut abstimmen. Keine Retries, Timeoutänderungen oder schwächeren Assertions.

Alternative: hier stoppen und die bestätigten Assertionfehler sowie die noch nicht erreichten Lifecycle-/Artifact-Gates offen lassen. Beide Wege behalten A/Q als **nicht PASS**, bis das volle Gate vollständig besteht.

## Status

Fortsetzung 2026-11-22: Die vier bestätigten Testassertions wurden gebündelt korrigiert. Gezielter isolierter Realbrowserlauf: 10/10 PASS (inkl. Setup und abhängiger `recurrence-activity.real.spec.ts`). Direktes ESLint sowie Prettier mit `apps/web/package.json` bestanden.

Ein vollständiger `npm.cmd run quality:full` stoppte bei `format:check`; spätere Gates liefen nicht. `test-results/quality.json` dokumentiert HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`, dirty=true und die Prüfreihenfolge. Die CLI berücksichtigt `.editorconfig`, der Repo-Checker tat es nicht, da `prettier.resolveConfig(filepath)` ohne `{ editorconfig: true }` aufgerufen wurde. Ein API-Abgleich mit dieser Option bestätigte alle vier Dateien als formatiert.

Nach Nutzergenehmigung wurde `scripts/check-style.mjs` gezielt mit `{ editorconfig: true }` korrigiert. Danach wurden alle 99 vom Format-Gate beanstandeten geänderten/neuen Dateien in einem Batch formatiert. Format, Lint und der eine anschließende vollständige `quality:full`-Lauf bestanden. A-V10/Q-V10 sind PASS; Details stehen im aktuellen Abschlussabschnitt von `checks.md`. Kein Commit oder Phasenübergang.
