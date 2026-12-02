# V22 – Eine manuell verknüpfte Buchung löschen

**Ausgangslage.** `feature/recurrences_2` auf `94daaf3`, Arbeitsbaum vor der Planung sauber. [V21](V21.md) hat Umhängen und Lösen abgenommen. V22 erweitert das Löschen im Buchungsbereich.

## Was der Nutzer sehen soll

Eine doppelt erfasste manuelle Rechnung wurde einer Vorlage zugeordnet. Beim Löschen sieht der Nutzer zuerst die Rechnung, ihre Teilbuchungen und den zugeordneten Termin. Ist der Termin im laufenden Kontomonat fällig, entscheidet der Nutzer, ob er ohne Buchung freigegeben oder ausgesetzt wird. Beide Entscheidungen verhindern, dass Ensure sofort eine neue Buchung erzeugt. Nach der Bestätigung sind Rechnung und Teilbuchungen entfernt, und im Verlauf bleibt der gewählte Terminzustand sichtbar. Bei einem vergangenen Termin entsteht keine Nachbuchung.

## Umsetzung

1. **Löschfolgen anzeigen.** Die bestehende Löschaktion öffnet für manuell verknüpfte Hauptbuchungen eine schreibfreie Vorschau. Die Bestätigung bezieht sich auf die gezeigte Buchung, ihre Teilbuchungen und die Version der Vorlage. Der gewöhnliche Löschpfad für unverknüpfte manuelle Buchungen bleibt verfügbar. Automatisch erzeugte offene Buchungen bieten die bestehenden Fachaktionen wie Aussetzen an.
2. **Löschen und Terminauflösung gemeinsam speichern.** Der vorhandene `DELETE /api/transactions/:id` prüft Konto, Berechtigung, Buchungsherkunft, aktuelle Belegung und Vorschauversion in derselben MongoDB-Transaktion. Hauptbuchung, Teilbuchungen, Vorkommenszustand und das zentrale Löschereignis bilden einen Commit. Die Terminauflösung ist Teil dieser Löschung und erzeugt keine zusätzliche Unlink-Aktivität. Frühere Aktivitäten bleiben erhalten.
3. **Konflikt und Antwortverlust behandeln.** Bei 409 lädt die UI eine neue Vorschau und verlangt eine erneute Bestätigung. Nach einer unklaren Antwort prüft sie Buchung und Activity. Ein bereits ausgeführtes DELETE erzeugt bei Wiederholung kein weiteres Ereignis. Die vollständige Vorlagenlöschung gehört zu V23.

## Geplante Dateien

| Dateien | Aufgabe |
| --- | --- |
| `packages/contracts/src/transactions.ts`, `packages/contracts/src/endpoints.ts`, `apps/api/docs/openapi.yaml`, `docs/architecture/api-endpoints.md` | Vorschau und versionsgebundene Bestätigung gemeinsam typisieren. Den bestehenden DELETE für unverknüpfte Buchungen kompatibel halten. |
| `apps/api/src/routes/transactions.ts`, `apps/api/src/services/recurrence-transaction-delete.ts` (neu), `apps/api/src/config/recurrence-features.ts` | Atomaren Löschzweig und Schutz für automatisch erzeugte Buchungen am bestehenden Transaktionspfad umsetzen. Kontoprüfung, Activity-Writer und V21-Regeln für die alte Belegung wiederverwenden. Feature für isolierte Tests freischalten. |
| `apps/web/src/app/transactions/domain/transactions-api.service.ts`, `apps/web/src/app/transactions/transactions-page/transaction-list/transaction-list.ts` und `transaction-list.html` im selben Ordner, `apps/web/src/app/transactions/transactions-page/detail-editor/transaction-detail-editor.html`, `apps/web/src/app/transactions/transactions-page/transactions-page.routes.ts`, `apps/web/src/app/transactions/transactions-page/linked-delete/linked-delete.component.ts` und `linked-delete.component.html` (neu) | Die Löschvorschau aus der Buchung öffnen, geschützte Löschaktionen ausblenden und die Buchungsliste nach bestätigtem Erfolg aktualisieren. |
| `apps/web/src/app/core/auth/interceptors/creation.interceptor.ts` | Mutation-Proof an die tatsächlich gesendete URL einschließlich der Löschbestätigung binden. Nach 409 muss eine neu bestätigte Vorschau ihren eigenen Proof erhalten. |
| `apps/api/tests/fixtures/activity-stack.mjs`, `scripts/test-stack.mjs`, `apps/api/tests/integration/recurrence-v22-transaction-delete.test.mjs`, `apps/web/tests/e2e/recurrence-v22-transaction-delete.real.spec.ts`, `docs/agents/runs/V22.md` | Isolierte Tests, Laufzeitnachweise und Übergabe. |

## Abnahme

- **A-V22:** IT-25, GUI-10/17 und den offenen Löschteil von E2E-08 belegen. Beide Entscheidungen für aktuelle fällige Termine, historische Löschung, Teilbuchungen, Abbruch und Warnung im Browser prüfen. V14–V21 liefern die vorgelagerten E2E-08-Belege, soweit ihre Pfade unverändert bleiben.
- **Q-V22:** In realer isolierter API/MongoDB Parent, Children, Vorkommen, Salden und genau ein Löschereignis mit dem berechtigten Actor prüfen. Abbruch, Fremdkonto, generierte Pending, veraltete Vorschau, Konkurrenz mit Ensure und Zuordnungsänderungen, Rollback beim Eventfehler und Wiederholung nach Antwortverlust abdecken. Die betroffenen gewöhnlichen Transaktions- und Zuordnungspfade anhand des Diffs auswählen. Unabhängiger Schlussreview und externe Nachweise unter `../tobu-finance-support/agent-runs/V22/`. Der letzte V21-Lauf belegt einen funktionierenden seriellen Prüfpfad auf diesem Host. Das Vollgate folgt in V28.

**Quellen.** [Originalplan 01](../../../../tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md) V22, §25.V22, IT-25, R-EV-10/15/16 und §61.8 · [Kalenderplan 02](../../../../tobu-finance-agent-docs/02_Date_Month_Implementierungsplan.md) Kontomonat und BankDate · [Eventplan 03](../../../../tobu-finance-agent-docs/03_Eventsystem_Implementierungsplan.md) Actor und atomare Activity · [Use Cases 04](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) UC-R07/R08 · [UI 05](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) GUI-10/17 · [P03-Vertrag](../../architecture/recurrence-contract.md).

**STOP nach der Planung.** Die Umsetzung beginnt mit einem eigenen GO für V22.
