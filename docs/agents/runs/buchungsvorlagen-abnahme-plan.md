# Buchungsvorlagen für die manuelle Abnahme vorbereiten

Ausgang ist der saubere Branch `feature/recurrences_2` auf `04b0e83` mit grünem GitHub-Vollgate. Die Vorlagenfunktionen sind im normalen Start noch deaktiviert.

- `apps/api/src/config/recurrence-features.ts`, `apps/api/src/routes/recurrence-availability.ts` und `apps/api/src/server.ts` aktivieren alle fertigen Vorlagenfunktionen beim normalen Start. Die selektiven Schalter und Testendpunkte bleiben auf isolierte automatische Tests begrenzt. Bestehende Konto- und Rollenprüfungen gelten weiter.
- `apps/api/tests/unit/recurrence-features.test.mjs` prüft normale Defaults und selektive Testfreigaben. API-Build, Contract-Prüfung sowie betroffene isolierte Integrations- und Browserabläufe prüfen.
- Die konfigurierte lokale Docker-Datenbank starten, Migrationsstatus und Plan lesen. Ausstehende Migrationen nur auf dem verifizierten Ziel über den vorhandenen Runner anwenden. Vorhandene Daten erhalten und die normale Oberfläche für die Abnahme bereitstellen.
- `docs/architecture/recurrence-contract.md` und `docs/development.md` beschreiben die Aktivierung und den Einstieg in die manuelle Abnahme. Audit-Befunde, DB-Stand und Prüfergebnisse werden in `docs/agents/runs/buchungsvorlagen-abnahme.md` festgehalten. Gepinnte Pakete bleiben bis zur Freigabe konkreter Updates bestehen.

Das bisherige Docker-Volume hat keinen zugehörigen Container und der Startschutz blockiert die Übernahme. Die Abnahme verwendet deshalb das neue Projekt `tobu-finance-manual` und die Demo-Datenbank `tobu_finance_manual`. Die lokale, ignorierte `.env` wählt das neue Projekt und die neue Datenbank für den normalen Start aus.

Der normale Browserlauf zeigte eine weitere Sperre im Antwortvertrag. `packages/contracts/src/recurrences.ts` erlaubt den aktiven Zustand. `packages/contracts/tests/recurrences.test.mjs` prüft beide konsistenten Zustände und lehnt widersprüchliche Angaben ab. `apps/web/src/app/accounts/recurrences/account-entry-ensure.service.spec.ts` prüft den Kontoeinstieg im aktiven Zustand. Die generierte API-Beschreibung wird mitgeführt.
