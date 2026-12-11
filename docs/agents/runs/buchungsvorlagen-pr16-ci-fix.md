# Buchungsvorlagen – PR #16: Korrektur der Browserprüfungen

- Auf `e4e23e24763634d846bba09891100d5de298b2c2` scheiterten beide Jobs in der Mock-Browsersuite. Der globale Kalenderselektor traf sowohl den Monatsfilter als auch das Datumsfeld. Nach dem Zurücksetzen des Verlaufs traf der Test während der Ansichtsumstellung zwei gleichnamige Felder. [Ursprünglicher GitHub-Lauf](https://github.com/ChroniX6x/tobu-finance/actions/runs/48851138826).
- CAL-25 wählt jetzt das zum Datumsfeld gehörende Panel und prüft weiterhin den exakten PATCH-Wert in vier Zeitzonen. V11 wartet auf genau einen Verlaufsbereich und prüft weiterhin die leeren Werte beider Felder sowie das Ende der Fehlermeldung. Der unabhängige Review fand keine offenen Befunde. [Vorabplan](buchungsvorlagen-pr16-ci-fix-plan.md).
- Prüfstand war `feature/recurrences_2` auf `e4e23e2` mit uncommitteten Änderungen. `npm.cmd run e2e --workspace=@tobu/web -- tests/e2e/calendar-cross-zone.spec.ts tests/e2e/recurrence-list.spec.ts --workers=4` bestand am 11.12.2026 zwischen 19:12:18 und 19:15:16 UTC mit **37/37**. E2E-Typen, ESLint, Prettier und Diff-Prüfung bestanden. [Lokales Nachweisarchiv](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-pr16-ci-fix/MANIFEST.json).
- **Gezielte Prüfung bestanden.** Das Ergebnis des Vollgates und der abschließende V13-Nachweis bleiben der PR-CI vorbehalten. [PR #16](https://github.com/ChroniX6x/tobu-finance/pull/16).

## Zweiter CI-Lauf

- Auf `8dcccb002b720222da2a617f21416f18ce4cab57` bestanden der Windows-Job und alle **201 Mock-Browserfälle** unter Linux, einschließlich der zuvor korrigierten Fälle. Im isolierten Real-Browserblock bestanden **68/69** Prüfungen einschließlich Auth-Setup. [Zweiter GitHub-Lauf](https://github.com/ChroniX6x/tobu-finance/actions/runs/48856377407).
- Offen ist der V13-Deaktivierungstest in `apps/web/tests/e2e/recurrence-lifecycle.real.spec.ts:117`. Nach „Abbrechen“ trifft die Namenssuche „Schließen“ sowohl den Button der Detailansicht als auch den noch ausblendenden Dialogbutton „Deaktivierungsbestätigung schließen“. Der Lauf endet vor der Bestätigung der Deaktivierung.
- **Prozesskontrollpunkt nach zwei fehlgeschlagenen Vollgates.** Empfohlen ist, den Dialogabschluss explizit abzuwarten, „Schließen“ auf die Detailansicht zu begrenzen, ähnliche Selektoren im V13-Test gesammelt zu prüfen und zuerst den isolierten Lifecycle-Browserlauf auszuführen. Ein weiterer Vollgate-Start folgt erst nach Prozessentscheidung. Alternativ bleibt der Stand für die spätere Fortsetzung dokumentiert.

## V13-Nachprüfung nach Freigabe

- Der Test adressiert die Aktionen innerhalb des jeweiligen Dialogs und „Schließen“ innerhalb der Vorlagendetails. Vor dem Schließen des Panels wartet er auf den ausgeblendeten Dialog. Der unabhängige Review bestätigte die bestehenden fachlichen Prüfungen.
- Prüfstand war `feature/recurrences_2` auf `8dcccb002b720222da2a617f21416f18ce4cab57` mit uncommitteten Änderungen. `node scripts/test-stack.mjs browser recurrence-lifecycle.real.spec.ts` bestand am 11.12.2026 zwischen 21:44:22 und 21:47:28 UTC mit **5/5 einschließlich Auth-Setup**. Der Lauf deckte Deaktivierung und unveränderte offene Buchung, Aktivierungskonflikt, Monatsentscheidung sowie Kontowechsel ab. E2E-Typen, ESLint, Prettier und Diff-Prüfung bestanden. [Lokales Nachweisarchiv](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-pr16-ci-fix/MANIFEST.json).
- **V13 gezielt bestanden.** Das Ergebnis des Vollgates auf dem vollständigen PR-Stand ist ausstehend.
