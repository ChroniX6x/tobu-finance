# Real-E2E-Nacharbeit – kurzer Plan

## Ziel

Vier bestätigte stale Testassertions aus dem letzten Full-Gate gebündelt korrigieren. Anwendungs- und Runnerverhalten nicht verändern; keine Pflichtprüfung abschwächen.

## Dateien und Korrekturen

1. `apps/web/tests/e2e/activity.real.spec.ts`: den Activity-Fehler-Alert eindeutig anhand seines Textes selektieren; der Account-entry-Hinweis ist ein separater `role=alert`.
2. `apps/web/tests/e2e/recurrence-create.real.spec.ts`: den Create-Request-Mitschnitt auf den exakten Pfad `/recurrences` begrenzen, damit `/recurrences/ensure-current` nicht als Vorlagenerstellung gezählt wird.
3. `apps/web/tests/e2e/recurrence-entry.real.spec.ts`: erwartete Initiator-ID als Contract-String prüfen, nicht als BSON-ObjectId.
4. `apps/web/tests/e2e/recurrence-list.real.spec.ts`: beim Abbruch eindeutig den Footer-Button wählen.
5. `scripts/check-style.mjs`: Prettier-Konfiguration mit `editorconfig: true` auflösen, damit `.editorconfig`-Regeln auch im Repo-eigenen Format-Gate gelten.
6. `docs/agents/runs/V10-evidence/checks.md` und den Prozesscheckpoint um Ergebnis und Einschränkungen ergänzen.

## Prüfungen

- Nach dem gebündelten Edit: `format:check` und `lint`.
- Gezielte Realbrowser-Dateien auf dem isolierten Docker-Teststack: `activity.real.spec.ts`, `recurrence-create.real.spec.ts`, `recurrence-entry.real.spec.ts`, `recurrence-list.real.spec.ts`.
- Gezielte Realbrowser-Dateien bestanden 10/10. Nach dem gezielten Checkerfix folgen Format/Lint und genau ein vollständiger `quality:full`-Lauf.

## Ergebnis

Format/Lint bestanden. Ziel-Realbrowserlauf 10/10 PASS; anschließend vollständiger `quality:full` PASS mit Realbrowser 39/39, Integration 233/233 und allen übrigen Pflichtschritten. A-V10/Q-V10 PASS. Keine Commits, keine Entwicklungs-/Finanzdaten, kein Phasenübergang. Vollständige Nachweise in [checks.md](checks.md) und [full-gate-checkpoint-2026-11-22.md](full-gate-checkpoint-2026-11-22.md).
