# V11 – Evidence zum Prozesscheckpoint

- `contracts`: `npm.cmd run check:contracts` bestanden (57 Routen); der anfängliche Sandbox-`esbuild`-Fehler ist als Infrastrukturvorlauf in [V11.md](../V11.md) dokumentiert.
- `recurrence-detail-unit`: 2/2 bestanden.
- `recurrence-v11-detail-integration`: 1/1 bestanden gegen lokales isoliertes ReplicaSet und echte Express-HTTP-Grenze.
- `recurrence-list-mock-e2e`, erster Lauf: fehlgeschlagener strikter Titel-Locator; siehe `test-results/recurrence-list-V10-mock-b-3981d-ion-restores-the-list-state-chromium/`.
- `recurrence-list-mock-e2e`, zweiter Lauf: fehlgeschlagener strikter Status-Locator; siehe `test-results/recurrence-list-V11-mock-b-1f631-n-preserve-navigation-state-chromium/`.
- `recurrence-list-mock-e2e`, spätere Läufe: nach gebündelten Bereichs-Locators noch eine veraltete Tab-Annahme auf der Detailroute; danach Rücknavigation zur Liste ergänzt. Letzter gezielter Lauf PASS 1/1.
- `recurrence-detail.real-e2e`, vierter Lauf: PASS 2/2 einschließlich Auth-Setup. Detail, virtuelle Vorschau, Verlauf, Versionen und Rückkehr zur Liste mit unverändertem Such-/Filterzustand. Snapshot der Events, Occurrences und Transactions vor/nach dem Leseablauf identisch. Die ersten drei Läufe waren ausschließlich veraltete/falsche Testannahmen und sind als Historie in `V11.md` festgehalten.
- Geprüfter Quellstand: Branch `feature/recurrences_2`, HEAD `1090b01353222e9ed3e33bd9244f40d98c3dd365`, dirty=true. Mock-E2E und Real-E2E PASS. A/Q bleibt NOT-RUN bis unabhängiger Review und vollständigem Pflichtgate; keine V11-Abnahmebehauptung.
