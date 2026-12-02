# V24 – Letzte Version einer Buchungsvorlage verwerfen

**Ausgangslage.** `feature/recurrences_2` auf `e9bfdcf` mit sauberem Arbeitsbaum vor der Planung. V23 ist mit A/Q-PASS abgeschlossen. Versionshistorie, unveränderliche Revisionen und der zentrale Activity-Writer sind vorhanden. [V23-Abnahme](V23.md)

## Was der Nutzer sehen soll

Der Kontoinhaber wählt in der Versionshistorie bei der aktuellen Version **„Letzte Version verwerfen“**. Die Vorschau zeigt, welche frühere Version wieder aktuell wird, welche offenen Buchungen und Teilbuchungen entfallen und welche Aussetzungen erhalten bleiben. Bearbeitete offene Buchungen werden namentlich aufgeführt. Die letzte Version lässt sich nur verwerfen, wenn eine ältere gültige Version existiert und keine gebuchte, manuell verknüpfte oder anderweitig geschützte Buchung von ihr abhängt.

## Umsetzung

1. **Vorschau und Sperren.** Nur Kontoinhaber erhalten Zugriff. Der Server gleicht Vorkommen, Ausführungen und deren unveränderliche Erzeugungsherkunft mit der jüngsten gültigen Revision ab. Auch gelöste oder umgehängte Zuordnungen zählen. Gebuchte Ausführungen älterer Revisionen bleiben erhalten. Die Bestätigung bindet Version, betroffene Buchungen und den aktuellen Kontomonat.
2. **Rücknahme in einer Transaktion.** Die bestätigten offenen Buchungen und ihre zulässigen Teilbuchungen entfernen, die verworfene Revision als historisch referenzierbar markieren und den Vorlagenzeiger auf die vorherige gültige Revision setzen. Aussetzungen und ihre Herkunft bleiben erhalten. Die nächste Revisionsnummer läuft weiter. Bei einer aktiven Vorlage verlangt der Server „Jetzt erzeugen“ oder „Diesen Monat aussetzen“, wenn der aktuelle Termin nach der wieder gültigen Regel fällig und nach der Rücknahme noch offen ist. Die Transaktion speichert genau ein `recurrence.revision.discarded` und erfasst eine tatsächlich gewählte Erzeugung oder Aussetzung als eigenes Vorkommensereignis.
3. **Bestätigen und Historie aktualisieren.** Bei 409 lädt die UI eine neue Vorschau. Nach Antwortverlust wird das Ergebnis über denselben Befehl und die gespeicherte Activity geprüft. Danach zeigt die Historie die wieder gültige Fassung als aktuell und die verworfene Fassung als historischen Eintrag.

## Geplante Dateien

| Dateien | Aufgabe |
| --- | --- |
| `packages/contracts/src/recurrence-mvp.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/tests/recurrence-mvp-examples.mjs`, `packages/contracts/tests/recurrence-mvp.test.mjs`, `apps/api/docs/openapi.yaml`, `docs/architecture/api-endpoints.md` | Vorhandene P03-Endpunkte für Vorschau und Bestätigung aktivieren. Vorschau, Namensliste bearbeiteter Buchungen, Kontomonatsentscheidung und geprüften Datenstand typisieren. |
| `apps/api/src/routes/recurrence-detail.ts`, `apps/api/src/services/recurrence-discard.ts` (neu) | Owner-Endpunkte und Transaktion. Vorhandene Konto-/Activity-Prüfungen, Kalenderlogik, Erzeugung offener Buchungen und V23-Regeln zur Löschbarkeit von Buchungen und Teilen wiederverwenden. |
| `apps/api/src/services/recurrence-detail.ts` | Die vorhandene Projektion der Befehlsantwort auch ohne Vorkommensabfrage nutzen. Das Schreibresultat entsteht in der Transaktion. |
| `apps/api/src/services/recurrence-occurrence-actions.ts`, `apps/api/src/services/recurrence-activity-scope.ts` | Beim späteren Aufheben eines erhaltenen Skips die gültige Regel anwenden. Beim vorbereitenden Versionswechsel den im selben Befehl erzeugten Termin an die neue Revision der Vorlage binden. |
| `apps/api/src/services/recurrence-delete.ts` | Falls für die Wiederverwendung erforderlich, die Zustandsprüfung von Haupt- und Teilbuchungen aus V23 verfügbar machen. Die vollständige Löschung dann als betroffene Regression nachprüfen. |
| `apps/api/src/config/recurrence-features.ts`, `apps/api/tests/fixtures/activity-stack.mjs`, `scripts/test-stack.mjs` | Route für isolierte Tests freischalten. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.ts`, `apps/web/src/app/accounts/recurrences/recurrence-detail.component.html`, `apps/web/src/app/accounts/recurrences/recurrence-detail.service.ts`, `apps/web/src/app/accounts/recurrences/recurrence-discard.component.ts` und `apps/web/src/app/accounts/recurrences/recurrence-discard.component.html` (neu) | Aktion in der Versionshistorie, Vorschau, Bestätigung und Aktualisierung der Versionsauswahl. |
| `apps/api/tests/integration/recurrence-v24-discard.test.mjs`, `apps/web/tests/e2e/recurrence-v24-discard.real.spec.ts`, `docs/agents/runs/V24.md` | Isolierte Laufzeitnachweise und Übergabe. |

## Abnahme

- **A-V24** · IT-34–38, E2E-06 und GUI-13. V3 wird verworfen und V2 direkt aktuell. Ältere gebuchte Buchungen und Aussetzungen bleiben erhalten. Bearbeitete offene Buchungen sind vor der Löschung sichtbar. Beide Monatsentscheidungen, der Fall ohne notwendige Wahl und der nächste Edit mit neuer, unverbrauchter Revisionsnummer werden geprüft.
- **Q-V24** · IT-39, R-EV-06/16 und der echte Discard-Anteil von EIT-28. Rechte, geschützte Herkunft, Konkurrenz mit Ensure, Buchen, Link, Edit und Full Delete, Rollback bei Eventinsert und Commit sowie Wiederholung nach Antwortverlust prüfen. Datenbestand und Events jeweils vor und nach dem Aufruf vergleichen.
- Zuerst Verträge, Typen und die tatsächlich betroffenen Regressionen prüfen. Danach isolierte API-/MongoDB- und Realbrowser-Nachweise mit unabhängigem Schlussreview. Betroffene Tests und Auswahl begründen. Das Vollgate folgt in V28. Aktuell ist kein Planungsblocker bekannt.

**Quellen.** [Originalplan 01](../../../../tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md) V24, §25.V24, D-04/DEC-0040, R-EV-06/16 und §61.8 · [Kalenderplan 02](../../../../tobu-finance-agent-docs/02_Date_Month_Implementierungsplan.md) Kontomonat · [Eventplan 03](../../../../tobu-finance-agent-docs/03_Eventsystem_Implementierungsplan.md) EIT-28 · [Use Cases 04](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) Abschnitt 7, IT-34–39 und E2E-06 · [UI 05](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) §0B.7 und GUI-13.

**STOP nach der Planung.** Die Umsetzung beginnt mit einem eigenen GO für V24.
