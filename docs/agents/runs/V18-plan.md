# V18 – Tatsächlichen Buchungsbetrag für künftige Ausführungen übernehmen

**Ausgangspunkt**

`feature/recurrences_2` auf `3aaf16e`, Arbeitsbaum zu Planungsbeginn sauber. [V12](V12.md) hat die Vorlagenrevisionen abgenommen, [V14](V14.md) die Bestätigung offener generierter Buchungen und [V17](V17.md) deren Versionshistorie.

## Was der Nutzer sehen soll

Für eine Stromrechnung waren 80 € erwartet. Die Rechnung beträgt 92 €. Im Buchungseditor trägt der Nutzer 92 € und den tatsächlichen Buchungstag ein.

| Auswahl beim Bestätigen                                              | Ergebnis                                                                                                                                                           |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Checkbox bleibt aus                                                  | Die Rechnung wird mit 92 € gebucht. Der erwartete Vorlagenbetrag bleibt 80 €.                                                                                      |
| „Diesen Betrag auch für zukünftige Buchungen verwenden“ ist angehakt | Die Rechnung wird mit 92 € gebucht. Eine neue Vorlagenrevision setzt den erwarteten Betrag auf 92 €. Erst nachfolgend erzeugte Ausführungen verwenden diesen Wert. |

Die Checkbox beginnt ausgeschaltet und erscheint bei der Bestätigung einer zugeordneten offenen Hauptbuchung. Ein Hinweis erklärt die neue Revision und die Wirkung auf spätere Erzeugungen. Vorhandene offene und gebuchte Ausführungen behalten ihre gespeicherten Werte. Die gerade bestätigte Rechnung behält ihren Vorkommensschlüssel und ihren Link zur ursprünglichen Quellrevision. Ihr Finanzmonat folgt dem tatsächlichen Buchungstag. Eine aus einer Nullbetrag-Revision erzeugte offene Buchung erfordert wie bisher einen positiven Istbetrag.

## Vorgehen

1. **Eine Buchungsanfrage für die gesamte Aktion.** Den bestehenden Transaktions-PATCH um eine optionale, streng typisierte Übernahmeabsicht mit erwarteter Vorlagenversion erweitern. Der Server ermittelt die Zielvorlage aus der kontogebundenen Zuordnung der gespeicherten Hauptbuchung und verwendet deren zu speichernden Istbetrag. Die Anzeige erhält die aktuelle Vorlagenversion im autorisierten Transaktionsread. Die Quellrevision aus V17 bleibt ein separater historischer Bezug. Im V18-Umfang ist die generierte Pending-Hauptbuchung der bereits implementierte Zuordnungspfad.
2. **Buchung, Revision und Ereignisse gemeinsam speichern.** Die bestehende Buchungs-, Split- und BankDate-Logik beibehalten. In derselben MongoDB-Transaktion die Schreibberechtigung, Zuordnung und erwartete Vorlagenversion prüfen. Aus der aktuellen Konfiguration nur den erwarteten Betrag ersetzen, die neue Revision speichern und den Root per Versionsvergleich aktualisieren. Mit dem zentralen Eventwriter die normalen Transaktionsereignisse und genau ein `recurrence.config.updated` mit alter und neuer Revisions-ID und `expectedAmountMinor` als einzigem geändertem Feld schreiben. Einen Fehler beim Vorlagen- oder Eventwrite muss die gesamte Aktion zurückrollen. Die Vorlagenlogik für Rhythmuswechsel und die Erzeugung von Vorkommen wird für diesen Betragsschritt nicht aufgerufen.
3. **Konflikt und Antwortverlust im Buchungseditor handhaben.** Bei geänderter Vorlage oder Zuordnung die Eingaben erhalten und eine erneute bewusste Entscheidung auf Basis des aktualisierten Stands verlangen. Bei unklarer Antwort denselben Auftrag und bestehenden Mutation-Proof für den autorisierten Readback behalten. Erst nach bestätigtem Serverergebnis Erfolg anzeigen. Den Wiederholungsnachweis vor der UI-Integration am echten Schreibpfad prüfen, weil dessen aktuelle Proof-Identität den sich beim Buchen ändernden Transaktionsstand einbezieht.

Für einen bereits identischen Vorlagenbetrag gilt der bestehende No-op-Vertrag. Der Editor erklärt, dass der Vorlagenbetrag bereits übereinstimmt. Der Server erzeugt dafür weder eine zusätzliche Revision noch ein Config-Ereignis. Die normale Buchungsbestätigung bleibt möglich.

## Betroffene Dateien

- `packages/contracts/src/transactions.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/tests/contracts.test.mjs` und `apps/api/docs/openapi.yaml` für die optionale Übernahmeabsicht, die Anzeige-Metadaten und die dokumentierten Fehler.
- `apps/api/src/routes/transactions.ts` für autorisierten Read, Zulässigkeit und Einbindung des optionalen Writes in den V14-Pfad. `apps/api/src/services/activity-route.ts` für die gemeinsame Transaktion und den Readback mit dem vorhandenen Activity-Scope. `apps/api/src/services/recurrence-update.ts` für wiederverwendbare V12-Logik zur Erstellung einer Revision und zum Root-Versionsvergleich.
- `apps/web/src/app/transactions/transactions-page/detail-editor/transaction-detail-editor.ts`, `transaction-detail-editor.html` und `transaction-detail-editor.spec.ts` für Checkbox, Reset beim Buchungs- oder Kontowechsel, Bestätigung und Fehlerrückmeldung. `apps/web/src/app/transactions/state/transaction-page.state.ts` für den bestätigten Readback und die Übernahme der neuen Metadaten.
- `apps/api/src/config/recurrence-features.ts` und `scripts/test-stack.mjs`, falls ein eigener isolierter V18-Schalter für den gemeinsamen Read-/Write-Pfad erforderlich ist. Der bestehende Rollout-Status der neuen Vorlagen bleibt bestehen.
- `apps/api/tests/integration/recurrence-v18-amount.test.mjs`, `apps/web/tests/e2e/recurrence-v18-amount.real.spec.ts` und `docs/agents/runs/V18.md` für die eigenständigen Nachweise. V14 und V17 dienen als bestehende Regressionen.

## Abnahme und Reihenfolge der Prüfungen

- **A-V18** deckt UC-R11, GUI-11 und IT-16 ab. Checkbox aus ergibt nur die Buchung. Checkbox an ergibt bei einem geänderten Betrag zusätzlich eine Revision. Testdaten enthalten bereits offene und gebuchte Ausführungen. In V17 ist der alte Herkunftslink weiterhin nachvollziehbar.
- **Q-V18** deckt auch den Betragsteil von E2E-08 und R-EV-03/10 ab. Isoliert mit echter API und MongoDB prüfen, dass ein konkurrierender Edit, Berechtigungsentzug, unzulässiger Parent, 0-Cent-Confirm oder erzwungener Write-/Eventfehler keine Teilwrites erzeugt. Antwortverlust und erneuter Aufruf dürfen keine zweite Buchung, Revision oder Eventserie erzeugen. Split, Buchungsmonat, Salden und Kontogrenzen im selben Teststand abgleichen.
- Zuerst Verträge, betroffene Consumer, Fixtures und die beiden Speicherausgänge prüfen. Die Realbrowserfälle für „Aus“, „An“ und „Konflikt“ mit unabhängigen Fixtures und sichtbaren Ergebnissen ausführen. In V18 ausschließlich neue, geänderte und verhaltensseitig betroffene Tests ausführen, einschließlich der tatsächlich betroffenen V14- und V17-Regressionen. Auswahl und Ergebnis im Run dokumentieren und den unabhängigen Schlussreview abschließen. Das vollständige Gate ist nach Originalplan 01 §61.8 für V28 vorgesehen. Rohbelege stehen im Geschwisterarchiv unter `agent-runs/V18/evidence/`.

**Originalquellen**

[Plan 01](../../../../tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md) V18, §25.V18, IT-16, K-03, D-08/D-10, R-EV-03/10 und §61 · [Kalenderplan 02](../../../../tobu-finance-agent-docs/02_Date_Month_Implementierungsplan.md) BankDate · [Eventplan 03](../../../../tobu-finance-agent-docs/03_Eventsystem_Implementierungsplan.md) zentrale Ereignisschreiblogik · [Use Cases 04](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) UC-R11 und E2E-08 · [UI 05](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) §0E.6 und GUI-11.

**STOP nach der Planung.** Die Umsetzung beginnt mit einem eigenen GO für V18.

## Änderungen nach dem Umsetzungs-GO

Der Betragspfad verwendet den bestehenden PATCH-Endpunkt. Die Metadaten enthalten die erwartete Vorlagen- und Buchungsversion. Die bestehende Buchungsaktivität dient bei identischem signiertem Auftrag als Commit-Nachweis. `packages/contracts/src/endpoints.ts` wird über das aktualisierte Schema versorgt. Der V18-Testschalter wird in `scripts/test-stack.mjs` und `apps/api/tests/fixtures/activity-stack.mjs` aktiviert.

Nach einem 409 lädt der Editor über `transaction-page.actions.ts` und `transaction-page.state.ts` nur die ausgewählte Buchung neu. Er übernimmt die tatsächlich bearbeiteten Werte in den aktualisierten Stand und verlangt eine erneute Auswahl der Checkbox. Der V18-Realbrowserfall prüft den vollständigen Ablauf. Der V14-Realbrowserfall prüft die standardmäßig ausgeschaltete Checkbox.
