# V20 – Vorhandene Buchung mit einem Vorkommen verknüpfen

**Ausgangslage.** `feature/recurrences_2` auf `5dbc11f`, Arbeitsbaum vor der Planung sauber. [V19](V19.md) hat Suche und Vergleich abgenommen. [D07](D07.md) liefert die eindeutige Vorkommensbelegung und [V15](V15.md) den geprüften Umgang mit einer zu entfernenden offenen Buchung.

## Was der Nutzer sehen soll

Zur Vorlage „Stromabschlag“ ist für Oktober eine offene Buchung über 80 € entstanden. Die tatsächliche Rechnung über 94,50 € wurde am 3. November gebucht. Der Nutzer wählt diese Rechnung aus und sieht vor der Bestätigung, welche offene Buchung samt eventuellen Teilbuchungen entfernt würde. Wurde sie bearbeitet, nennt die Vorschau die betroffenen Änderungen. Nach der Bestätigung erfüllt die Novemberbuchung das Oktober-Vorkommen. Betrag, Buchungstag, Finanzmonat, Zahlungsquelle und Teilbuchungen der Rechnung bleiben erhalten. Abbrechen erhält beide Buchungen.

## Umsetzung

1. **Vorschau aus beiden Einstiegen öffnen.** In der Vorlagenhistorie die Suche aus V19 fortsetzen. Im normalen Buchungsdetail bei einer freien manuellen Hauptbuchung mit Bearbeitungsrecht passende Vorkommen vorschlagen und weitere im selben Konto suchen lassen. Beide Wege führen zur selben Bestätigung. Der Server prüft das konkrete Ziel und die ausgewählte Hauptbuchung schreibfrei und liefert die Versionen sowie den gegebenenfalls zu bestätigenden Verlust. Grundlage für die Warnung sind die Erzeugungsrevision und die aktuell gespeicherte Dublette samt Teilbuchungen.
2. **Bestätigung atomar speichern.** Den vorgesehenen `POST …/occurrences/:occurrenceKey/link` umsetzen. Konto, Berechtigung, Quellrevision, Belegung und die in der Vorschau gezeigten Versionen in derselben MongoDB-Transaktion erneut prüfen. Dort die manuelle Hauptbuchung zuordnen, eine bestätigte generierte offene Dublette samt zulässigen Teilbuchungen entfernen und genau ein `occurrence.linked` in der zentralen Activity schreiben. Eine bereits gebuchte generierte Buchung ist geschützt. Der Zuordnungsauftrag erzeugt keine weitere Buchungsaktivität.
3. **Konflikte und Antwortverlust sichtbar behandeln.** Bei einem veralteten Stand die Vorschau erneuern und erneut bestätigen lassen. Bei unklarer Antwort denselben Auftrag anhand seiner Command-ID und des vorhandenen Activity-Nachweises wiedererkennen. Nach Erfolg Buchung und Verlauf aktualisieren. Umhängen und Lösen folgen in V21.

## Geplante Dateien

| Dateien | Aufgabe |
| --- | --- |
| `packages/contracts/src/recurrence-mvp.ts`, `packages/contracts/src/transactions.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/tests/recurrence-mvp-examples.mjs`, `packages/contracts/tests/recurrence-mvp.test.mjs`, `apps/api/docs/openapi.yaml`, `docs/architecture/api-endpoints.md` | Vorhandenen P03-Linkvertrag und schreibfreie Vorschau gemeinsam typisieren. Ein Vergleichswert bindet die Bestätigung an die gezeigten Versionen von Ziel, Kandidat und Dublette. Das normale Buchungsdetail erhält ein optionales Signal für die Aktion. |
| `apps/api/src/routes/recurrence-detail.ts`, `apps/api/src/services/recurrence-link.ts` (neu), `apps/api/src/services/recurrence-detail.ts` | Konto-Endpunkte für Vorschau und atomare Zuordnung in derselben Route wie die Kandidatensuche. Die Schutzprüfungen der V15-Pending-Entfernung und die zentrale Activity-Schreibgrenze übernehmen. |
| `apps/api/src/config/recurrence-features.ts`, `scripts/test-stack.mjs`, `apps/api/tests/fixtures/activity-stack.mjs` | V20 für isolierte Tests freischalten. |
| `apps/api/src/routes/transactions.ts` | Aktion für freie manuelle Hauptbuchungen im vorhandenen Transaktionsread melden. |
| `apps/web/src/app/accounts/recurrences/recurrence-link-candidates.component.ts`, `apps/web/src/app/accounts/recurrences/recurrence-link-candidates.component.html`, `apps/web/src/app/accounts/recurrences/recurrence-detail.service.ts` | Vergleich um Vorschau, Bestätigung und Konfliktanzeige ergänzen. |
| `apps/web/src/app/transactions/transactions-page/detail-editor/transaction-detail-editor.ts`, `apps/web/src/app/transactions/transactions-page/detail-editor/transaction-detail-editor.html`, `apps/web/src/app/transactions/transactions-page/transactions-page.routes.ts`, `apps/web/src/app/accounts/recurrences/recurrence-link-target.component.ts` und `apps/web/src/app/accounts/recurrences/recurrence-link-target.component.html` (neu) | Einstieg aus dem Buchungsdetail und Auswahl eines zulässigen Vorkommens. Bestehende Vorlagen- und Verlaufsdaten für die Auswahl nutzen. |
| `apps/api/tests/integration/recurrence-v20-link.test.mjs`, `apps/web/tests/e2e/recurrence-v20-link.real.spec.ts`, `docs/agents/runs/V20.md` (neu) | Fachliche Abnahme, reale Datenbank- und Browsernachweise. |

## Abnahme

- **A-V20:** Beide Einstiege, Vorschau mit Warnung, Abbruch und Bestätigung prüfen. Die abweichende Rechnung bleibt erhalten, die bestätigte Dublette verschwindet und im Verlauf steht genau eine manuell zugeordnete Hauptbuchung. E2E-08 und GUI-10 für das Verknüpfen belegen. GUI-06 mit virtuellen, offenen, gebuchten, ausgesetzten und manuell zugeordneten Fällen sowie aktivem und inaktivem Vorlagenstatus nachweisen.
- **Q-V20:** IT-20–22 und R-EV-14/16 auf isolierter realer API/MongoDB prüfen. Dazu zählen manuelle gebuchte und offene Hauptbuchungen, Owner und registrierte Mitglieder, fremde Konten, Split-Kinder, belegte Ziele und generische Transaktionsschreibsperren. Parallele Zuordnungen desselben Ziels oder derselben Hauptbuchung, Link gegen Ensure und Löschen sowie Wiederholung nach Antwortverlust prüfen. Fehlereinwürfe bei der Entfernung, Zuordnung und beim Event müssen sämtliche Teiländerungen zurückrollen. Datenbank und Activity vor und nach den Fällen vergleichen, einschließlich BankDate, Finanzmonat, ursprünglicher Buchungsaktivität, Split-Daten und Summen.
- Nach §61.8 nur die neuen und tatsächlich betroffenen Prüfungen starten. Kandidatensuche V19 und die betroffenen Teilpfade aus V15, D07 und Transaktionsberechtigungen anhand des Diffs auswählen. Unabhängigen Schlussreview und externe Nachweise unter `../tobu-finance-support/agent-runs/V20/` einplanen. Das Vollgate folgt in V28. Der aus V18 dokumentierte Importdrift der API-Copilot-Anweisungen bleibt bei der Prüfbewertung sichtbar.

**Quellen.** [Originalplan 01](../../../../tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md) V20, §25.V20, IT-20–22, R-EV-14/16 und §61.8 · [Kalenderplan 02](../../../../tobu-finance-agent-docs/02_Date_Month_Implementierungsplan.md) BankDate · [Eventplan 03](../../../../tobu-finance-agent-docs/03_Eventsystem_Implementierungsplan.md) Actor, Atomarität und Wiederholung · [Use Cases 04](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) UC-R08 · [UI 05](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) §§0B.4/0B.6/0B.8, GUI-06/10.

**STOP nach der Planung.** Die Umsetzung beginnt mit einem eigenen GO für V20.
