# Testinfrastruktur – Vorabplan

Die Aufgabe läuft vor der noch offenen V16-Qualitätsabnahme. V16 ist separat als `60c6d7a` gesichert. Der Infrastruktur-Commit enthält die bereits geprüfte Lifecycle-Korrektur und die hier belegten Änderungen.

1. Den realen Contract-Watcher zusammen mit dem Migrationsgenerator seriell und mit zwei gleichzeitig laufenden Testdateien messen. Die unnötigen Standardbibliotheken im Testfixture eingrenzen. Bei einem Fehlschlag Zeitpunkt, letzte Compilerdiagnostik und Startup-Signal ausgeben. Fehlerfall ohne Emit, erfolgreiche Ausgabe und anschließender Watch-Rebuild bleiben geprüft.
2. Die Realbrowser-Isolation überprüfen. Auth-Datei aus dem fest benannten Workspace-Pfad in das ohnehin pro Lauf erzeugte temporäre Verzeichnis verlagern und Protokoll-/Trace-Ausgabe pro Realbrowserlauf trennen. Die Integration bleibt bei exklusivem MongoDB-Serverzustand seriell. Mockbrowser und Tooling prüfen weiter parallel.
3. `quality.json` um Phasendauern, Worker-Konfiguration und Ressourcen des Rechners ergänzen. Den gezielten Parallelvergleich zuerst ausführen. Nach grünen Vorprüfungen folgen zwei vollständige Läufe mit mindestens zwei Mock-Workern auf demselben Stand und einem dokumentierten langsameren Profil. Bei einem neuen Fehlschlag den Prozesskontrollpunkt anwenden.

| Datei | Zweck |
| --- | --- |
| `scripts/tests/workspace-start.test.mjs` | TypeScript-Last des kleinen Watcher-Fixtures und Diagnostik bei fehlendem Signal. |
| `scripts/test-stack.mjs`, `apps/web/playwright.config.ts`, `apps/web/tests/e2e/helpers/global-setup.ts` | Laufbezogene Browser-Auth und Testergebnisse. |
| `scripts/quality.mjs`, `docs/development.md` | Laufzeit- und Parallelitätsnachweis, Bedienung lokal und in CI. |
| `scripts/lib/processes.mjs`, `scripts/verify-phase3.mjs`, `scripts/tests/tooling.test.mjs` | Bereits vorgezogene Lifecycle-Korrektur mit gezieltem Limit und Abbruch. |
| `docs/agents/runs/test-infrastruktur-zuverlaessigkeit.md` | Reihenfolge, Befunde und A/Q-Nachweise. |
