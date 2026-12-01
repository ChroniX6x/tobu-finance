# V19 – Vorhandene Buchungen finden und vergleichen

**Ausgangspunkt**

`feature/recurrences_2` auf `579de34`, Arbeitsbaum zu Planungsbeginn sauber. Die Grundlagen sind die [Vorlagenliste V10](V10.md), die [Buchungsbestätigung V14](V14.md), die [Ausführungshistorie V16](V16.md) und die [Kontogrenzen P02](P02.md).

## Was der Nutzer sehen soll

Für den Oktobertermin der Stromvorlage waren 80 € erwartet. Unter „Vorhandene Buchung suchen“ sieht der Nutzer zuerst ähnliche Zahlungen. Die tatsächliche Rechnung kann aber 94,50 € betragen, „Abrechnung Energie“ heißen und erst am 3. November gebucht worden sein. Die freie Suche findet sie im selben Konto, auch bei anderer Kategorie. Ein Klick zeigt die Rechnung neben der erwarteten Ausführung. Ein weiterer Klick kann die Auswahl wechseln.

Die Gegenüberstellung zeigt den geplanten Monat und Betrag sowie Titel, Istbetrag, Buchungstag, Finanzmonat, Kategorie, Buchungsstatus und Zahlungsquelle der ausgewählten Buchung. Bei privater Zahlung erscheint der Zahler. Der Belegungsstatus macht sichtbar, welche Buchung frei ist. Wenn zum Vorkommen bereits eine automatisch erzeugte offene Buchung existiert, zeigt die Ansicht diese als mögliche Dublette für die spätere Bestätigung. V19 endet beim Vergleich. V20 übernimmt die bestätigte Verknüpfung und die Prüfung einer möglichen Entfernung.

## Vorgehen

1. **Ein Vorkommen als Ausgangspunkt wählen.** Aus der Ausführungshistorie öffnet sich die fokussierte Auswahlansicht im Buchungsbereich für den gewählten Monat. Der Server liest das Zielvorkommen und seine vorhandene offene Buchung im Konto. Für zulässige, noch unerfüllte Monate wird der Vergleich aus dem Zeitplan und der passenden Revision gelesen. Bereits erfüllte oder unzulässige Ziele erhalten einen erklärenden Zustand. Bei Rückkehr bleiben die Historienfilter erhalten. Vom normalen Buchungsdetail aus ist dieselbe Vergleichsansicht für den späteren Zuordnungseinstieg vorgesehen.
2. **Vorschläge und freie Suche getrennt anbieten.** Den bereits geplanten GET `/api/accounts/:accountId/recurrences/:recurrenceId/occurrences/:occurrenceKey/link-candidates` mit dem Shared Contract implementieren. Titelähnlichkeit, Betrag und zeitliche Nähe verbessern die Reihenfolge der Vorschläge. Die freie Suche nutzt nur ausdrücklich gewählte Filter wie Titel, Betrag, Kategorie und Buchungszeitraum. Sie kann deshalb auch Treffer mit abweichenden Finanzwerten finden. Eine feste Sortierung mit ID als letztem Kriterium und ein an Konto, Vorkommen und Filter gebundener Cursor sorgen für nachvollziehbare Seitenwechsel. Für den Buchungstag und Finanzmonat gelten die bestehenden BankDate- und MonthKey-Regeln.
3. **Zulässigkeit und Auswahl eindeutig zeigen.** Account-Owner und berechtigte registrierte Mitglieder lesen nur Buchungen ihres Kontos. Split-Kinder, reguläre generierte Ausführungen und anderweitig belegte Buchungen sind keine auswählbaren Kandidaten. Der Server berücksichtigt Legacy-Herkunft und vorhandene Zuordnungen; ein fehlendes Feld allein entscheidet nicht über die Zulässigkeit. Die Auswahl beginnt leer. Lade-, Leer- und Fehlerzustände bleiben getrennt, „Keine Vorschläge“ lässt die freie Suche offen. Bei Ziel- oder Kontowechsel werden Auswahl und laufende Anfragen verworfen. Auch Abbrechen und wiederholtes Auswählen verändern keine Finanzdaten, Vorkommen oder Aktivitäten.

## Geplante Dateien

- `packages/contracts/src/recurrence-mvp.ts` für Query und Ergebnis mit Zielkontext, Vorschlägen, paginierten Treffern und lesbarer Zuordnung. `packages/contracts/src/endpoints.ts`, `packages/contracts/tests/recurrence-mvp-examples.mjs`, `apps/api/docs/openapi.yaml` und das generierte Endpunktinventar begleiten die Registrierung.
- `apps/api/src/routes/recurrence-detail.ts` für den autorisierten GET. `apps/api/src/services/recurrence-candidates.ts` für die kontogebundene Zielauflösung, Suche, Rangfolge und Projektion. Bei der Umsetzung nur tatsächlich nutzbare vorhandene Indizes zugrunde legen und den Abfrageplan mit repräsentativen Daten prüfen.
- `apps/web/src/app/accounts/recurrences/recurrence-link-candidates.component.ts` und `recurrence-link-candidates.component.html` für Suche und Vergleich. `recurrence-detail.service.ts` für den typisierten Read. `recurrence-detail.component.ts`, `recurrence-detail.component.html` und `apps/web/src/app/transactions/transactions-page/transactions-page.routes.ts` für den Einstieg und Rückweg.
- `apps/api/src/config/recurrence-features.ts`, `scripts/test-stack.mjs` und `apps/api/tests/fixtures/activity-stack.mjs` für die isolierte Aktivierung des neuen Reads. Der allgemeine Rollout bleibt separat.
- `apps/web/angular.json` nimmt die lokalen Verträge aus dem Dev-Server-Prebundle. Im ersten Browserlauf las Angular dort ein altes Verlaufsschema und verwarf die bereits korrekte API-Antwort.
- `apps/api/tests/unit/recurrence-candidates.test.mjs`, `apps/api/tests/integration/recurrence-candidates.test.mjs`, `apps/web/tests/e2e/recurrence-candidates.real.spec.ts` und `docs/agents/runs/V19.md` für Rangfolge, isolierte Datenbank- und Browsernachweise sowie Abnahme.

## Abnahme

- **A-V19:** Unpassende Vorschläge können ignoriert werden. Die freie Suche findet die abweichende Rechnung. Die Ansicht zeigt die erwartete Ausführung, eine vorhandene offene Dublette und die bewusst ausgewählte Zahlung. Bedienung und Rückweg funktionieren mit Tastatur und in schmaler Ansicht. Damit sind der Suchteil von UC-R08/IT-20 und die Auswahl aus GUI-10/E2E-08 belegt.
- **Q-V19:** Gezielte Tests für Ranking und Gleichstand, Pagination und Filterwechsel, leere Treffer, Parent/Child, belegte und freie Ziele, Kontowechsel sowie fremde oder fehlende Referenzen. Isoliert mit echter API und MongoDB prüfen, dass Suche, Auswahl, Doppelklick und Abbruch weder Finanzwerte noch Dokumente noch Events verändern. Der Realbrowser prüft Kandidatenwechsel mit abweichendem Betrag und Buchungsdatum. R-EV-14 erhält den fachlichen Schreibnachweis in V20.
- Nach Originalplan 01 §61.8 nur die neuen, geänderten und tatsächlich betroffenen Tests ausführen. Die Auswahl beim Umsetzungs-GO anhand der betroffenen Schnittstellen festhalten und unabhängig prüfen lassen. Rohbelege gehören nach `../tobu-finance-support/agent-runs/V19/evidence/`. Das Vollgate folgt in V28.

## Originalquellen

[Plan 01](../../../../tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md) V19, §25.V19, §26, IT-20, R-EV-14 und §61.8 · [Kalenderplan 02](../../../../tobu-finance-agent-docs/02_Date_Month_Implementierungsplan.md) BankDate · [Eventplan 03](../../../../tobu-finance-agent-docs/03_Eventsystem_Implementierungsplan.md) Ereignisfreiheit von Reads · [Use Cases 04](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) UC-R08 · [UI 05](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) §0E.4 und GUI-10.

**STOP nach der Planung.** Die Umsetzung beginnt mit einem eigenen GO für V19.
