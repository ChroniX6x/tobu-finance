# Buchungsvorlagen für die manuelle Abnahme

[Kurzplan](buchungsvorlagen-abnahme-plan.md) · Branch `feature/recurrences_2`, Ausgangscommit `04b0e8301822262af619b966b06181885d6878cb`. Die Änderungen wurden im Arbeitsbaum geprüft. Das [grüne GitHub-Vollgate](https://github.com/ChroniX6x/tobu-finance/actions/runs/47870102556) bezieht sich auf den Ausgangscommit.

## Lokaler Start und Datenbank

Alle Vorlagenfunktionen sind beim normalen Start aktiv. Die Oberfläche akzeptiert die aktive Verfügbarkeitsantwort. Die Tests können weiterhin einzelne Funktionen freischalten. Konto- und Rollenprüfungen gelten weiter.

Das bisherige Volume `tobu-finance-dev_mongo-data` bleibt erhalten. Der Startschutz verweigerte die Übernahme des Volumes ohne zugehörigen Container. Für die Abnahme wählt die lokale `.env` das Projekt `tobu-finance-manual` und die getrennte Datenbank `tobu_finance_manual`. `npm run setup` hat Baseline, alle erforderlichen Migrationen und Demo-Daten auf dem neuen Ziel eingerichtet. Der anschließende lesende Plan meldete keine ausstehenden Migrationen und keine Recovery. Die [Entwicklungsanleitung](../../development.md) beschreibt den Einstieg und die Demo-Konten.

## Dependency-Bewertung

`npm audit` meldete 88 betroffene Pakete, darunter 6 kritische und 36 hohe. `npm audit --omit=dev` meldete 34, darunter 4 kritische und 17 hohe. Die kritischen Laufzeitpakete sind Mongoose, `proxy-addr`, `cross-spawn` und `tar`. Mongoose, die Express-Abhängigkeiten und Eingabevalidierung haben für einen späteren externen Einsatz Vorrang. Bei Angular sind SSR-spezifische Hinweise für die derzeitige reine Browser-App nachrangig, während die Compiler- und Browserbefunde offen bleiben. `cross-spawn` und `tar` bleiben für Installations- und Toolingpfade zu prüfen. Die lokale Abnahme verwendet die auf Loopback gebundene Demo-Anwendung mit synthetischen Daten. Paketversionen wurden nicht geändert. [SECURITY-001](../../migration/open-issues.md#security-001-dependency-sicherheitsbefunde)

## Nachweise und offene Abnahme

API-Build, beide API-Konfigurationstests, 11 Vertragsfälle, die regenerierte OpenAPI-Beschreibung mit 71 Routen, fünf Angular-Tests zum Kontoeinstieg, Format, ESLint und `git diff --check` bestanden. Der unabhängige Code-Review der Aktivierung und des neuen Verfügbarkeitsvertrags meldete keine Blocker. Im isolierten Integrationslauf bestanden drei V08-Fälle einschließlich Rollenschutz. P03 erreichte sein Zeitlimit. Die restlichen Fälle wurden nach Abbruch des Nachlaufs nicht abgeschlossen. Ein aktuelles Vollgate und die manuelle Abnahme stehen offen.

Im normalen Browserstart bestanden Anmeldung, Kontoeinstieg, fünf aktive Verfügbarkeitswerte, der Abgleich des aktuellen Monats und die Vorlagenliste per Konto-URL. Die Aktion **Neue Vorlage** öffnete das Formular. Die App blieb unter `http://localhost:4200` gestartet. [Archivmanifest](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-abnahme/MANIFEST.json)
