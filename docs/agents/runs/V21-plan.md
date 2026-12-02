# V21 – Eine Buchungszuordnung ändern oder lösen

**Ausgangslage.** `feature/recurrences_2` auf `57c4f53`, Arbeitsbaum vor der Planung sauber. [V20](V20.md) hat die erste Zuordnung abgenommen. [V15](V15.md) und [D07](D07.md) liefern die Regeln zum Freigeben und Erzeugen. Der Sonderfall aus STOP-7 ist mit D-06 entschieden.

## Was der Nutzer sehen soll

Die Novemberrechnung wurde versehentlich dem Oktobertermin zugeordnet. Im Buchungsdetail oder im Vorlagenverlauf wählt der Nutzer „Zuordnung ändern“ und sieht die Buchung, den bisherigen Termin und das gewählte neue Ziel im Vergleich. „Zuordnung lösen“ entfernt die Beziehung zum Termin. Die Rechnung bleibt in beiden Fällen mit ihrem ursprünglichen Betrag, Buchungstag, Finanzmonat, ihrer Zahlungsquelle und ihren Teilbuchungen erhalten. Das gilt auch für eine automatisch erzeugte und inzwischen gebuchte Rechnung. Ihre Erzeugungsvorlage und ursprüngliche Revision bleiben sichtbar.

## Umsetzung

1. **Vorschau aus beiden Einstiegen öffnen.** Alte und neue Zuordnung getrennt von der Erzeugungsherkunft anzeigen. Die V20-Zielsuche und den kontrollierten Umgang mit einer gegebenenfalls entfernbaren offenen Dublette wiederverwenden. Ein erfülltes Ziel bleibt gesperrt. Die Vorschau bindet beide Vorkommen, die Vorlagenversionen und die betroffenen Hauptbuchungen an die Bestätigung.
2. **Über den bisherigen Termin entscheiden.** Liegt er im aktuellen Kontomonat, muss der Nutzer ausdrücklich „Jetzt Buchung erzeugen“ oder „Ohne Buchung freigeben“ wählen. Die Freigabe hinterlässt die dauerhafte Ensure-Sperre. Vergangene Termine erzeugen keine Nachbuchung. Künftige Vorschauen bleiben virtuell.
3. **Atomar speichern und sicher wiederholen.** `reassign` und `unlink` prüfen Konto, Berechtigung und Versionen erneut. Sie speichern die alte und neue Belegung, die aktuelle Zuordnung und das passende Activity-Ereignis in einer MongoDB-Transaktion. Bei veraltetem Stand zeigt die UI eine neue Vorschau. Bei unklarer Antwort prüft sie denselben Auftrag anhand der Command-ID.

## Geplante Dateien

| Dateien | Aufgabe |
| --- | --- |
| `packages/contracts/src/recurrence-mvp.ts`, `packages/contracts/src/transactions.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/tests/recurrence-mvp-examples.mjs`, `packages/contracts/tests/recurrence-mvp.test.mjs`, `apps/api/docs/openapi.yaml`, `docs/architecture/api-endpoints.md` | Vorschau und Bestätigung für beide Fachaktionen typisieren. Im Buchungsread die aktuelle Zuordnung separat von der Erzeugungsherkunft ausgeben. |
| `apps/api/src/routes/recurrence-detail.ts`, `apps/api/src/routes/transactions.ts`, `apps/api/src/services/recurrence-assignment.ts` (neu), `apps/api/src/services/recurrence-detail.ts`, `apps/api/src/services/recurrence-link.ts`, `apps/api/src/services/recurrence-activity-scope.ts` | Konto-Endpunkte und Zuordnungsdienst mit denselben Schutzprüfungen wie V20. Die Freigabe aus V15 und `apps/api/src/services/recurrence-generated-parent.ts` nutzen. Activity-Scope für Quelle und Ziel prüfen, einschließlich einer historisch aufgelösten Quelle. |
| `apps/api/src/config/recurrence-features.ts`, `apps/api/tests/fixtures/activity-stack.mjs`, `scripts/test-stack.mjs` | V21 isoliert freischalten. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.html`, `apps/web/src/app/accounts/recurrences/recurrence-detail.service.ts`, `apps/web/src/app/accounts/recurrences/recurrence-link-target.component.ts` und `recurrence-link-target.component.html` im selben Ordner, `apps/web/src/app/accounts/recurrences/recurrence-assignment.component.ts` und `recurrence-assignment.component.html` (neu), `apps/web/src/app/transactions/transactions-page/detail-editor/transaction-detail-editor.html`, `apps/web/src/app/transactions/transactions-page/transactions-page.routes.ts` | Beide Einstiege mit denselben Bestätigungs- und Konfliktzuständen verbinden. |
| `apps/api/tests/integration/recurrence-v21-assignment.test.mjs`, `apps/web/tests/e2e/recurrence-v21-assignment.real.spec.ts`, `docs/agents/runs/V21.md` (neu) | Gezielte Abnahme und prüfbare Übergabe. |

## Abnahme

- **A-V21:** IT-23/24, GUI-10 und E2E-08 für beide Aktionen. Manuelle und ursprünglich generierte gebuchte Hauptbuchungen prüfen. Beim Umhängen erhält nur das gewählte freie Ziel die Buchung. Beim Lösen bleibt sie bestehen. Vorschau, Abbruch, Konflikt und beide Entscheidungen für den aktuellen Monat im Browser belegen.
- **Q-V21:** Mit isolierter realer API/MongoDB Finanzfelder, gebuchte Splits und Konto-/Mitgliedssalden vor und nach der Korrektur vergleichen. R-EV-14/15/16 für Actor, Quell- und Zielbezug, Rollback und Wiederholung prüfen. Fremdreferenzen, belegte Ziele, paralleles Ensure/Link und doppelte Aufträge abdecken. Erzeugungsherkunft einer gebuchten generierten Buchung nach Umhängen und Lösen separat nachweisen.
- Vor dem Lauf die betroffenen V15-/V19-/V20-, Ensure-, Transaktions- und Activity-Regressionen anhand des Diffs auswählen. DB-Validatoren und Activity-Katalog vorab auf den D-06-Übergang prüfen. Falls eine Änderung nötig ist, den Plan vor der Umsetzung konkretisieren. Unabhängiger Schlussreview und externe Nachweise unter `../tobu-finance-support/agent-runs/V21/`. Das Vollgate folgt in V28.

**Quellen.** [Originalplan 01](../../../../tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md) V21, §25.V21, D-05/06, IT-23/24, R-EV-14–16 und §61.8 · [Kalenderplan 02](../../../../tobu-finance-agent-docs/02_Date_Month_Implementierungsplan.md) BankDate · [Eventplan 03](../../../../tobu-finance-agent-docs/03_Eventsystem_Implementierungsplan.md) Atomarität und Wiederholung · [Use Cases 04](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) UC-R08 · [UI 05](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) §§0B.4/0B.6/0B.8 und GUI-10 · [P03-Vertrag](../../architecture/recurrence-contract.md).

**STOP nach der Planung.** Die Umsetzung beginnt mit einem eigenen GO für V21.
