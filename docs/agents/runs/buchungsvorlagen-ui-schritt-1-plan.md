# Buchungsvorlagen – Schritt 1: Navigation und Bestandsschutz

Der bisherige Rollout- und Dokumentationsstand ist auf `feature/recurrences_2` in `e5a7dd7` gesichert. Grundlage sind die manuellen Findings, das [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md) und der [überarbeitete Entwurf](buchungsvorlagen-ui-entwurf-plan.md#überarbeitung-nach-der-ersten-durchsicht). Punkt 1 ist als [Ist/Soll-Abgleich](buchungsvorlagen-ui-schritt-1-bestand.md) dokumentiert. Der Auftrag zum Fortfahren gibt die Navigationspunkte 2 und 3 frei.

## Ziel und Ablauf

1. **Ist-Bestand festhalten.** Vor dem ersten Codewechsel eine kompakte Zuordnung pro betroffener Ansicht erstellen. Sie nennt sichtbare Felder und Daten, Aktionen samt Berechtigungen, Filter und Cursor, Dialoge, Spezialzustände und eingehende Links. Jeder Eintrag erhält eine Zielposition und eine Prüfung. Die App ist die Ausgangsbasis. Beispielinhalte und Auslassungen im Prototyp sind keine Vorgabe zum Entfernen. Bei unklarer Übernahme oder Wegfall eines Eintrags die Entscheidung vor dem Umbau vorlegen.
2. **Navigation geschlossen umbauen.** Unter `/accounts/:accountId/transactions/recurrences` die Liste, unter `…/recurrences/:recurrenceId` Liste und ausgewähltes Detail zeigen. Verlauf und Versionen bleiben als Detailansichten direkt erreichbar. Erstellen und Bearbeiten bleiben unter **Buchungen** markiert. Bestehende Einstiege wie `/accounts/:accountId/recurrences/create` und `?view=templates` weiterhin unterstützen. Nach bestätigtem Anlegen aus der Vorlagenliste die neue Vorlage direkt auswählen. Abbruch, Konflikte, unbestätigter Ausgang und Wiederaufnahme behalten ihre vorhandenen Schutz- und Informationsabläufe.
3. **Auswahl und Rückkehr prüfen.** Die gesamte Vorlagenzeile öffnen können. Zeilenmenüs bleiben eigenständig und per Tastatur erreichbar. Desktop zeigt Liste und Detail, mobil erhält das Detail Platz und führt beim Schließen zur vorherigen Liste zurück. Filter, Cursor und Scrollposition wiederherstellen. Für den Einzelfilter `transactionId` in der Buchungsliste eine sichtbare Aktion **Alle Buchungen anzeigen** vorsehen. Der ursprüngliche Direktlink öffnet weiterhin die konkrete Buchung. Die übrigen Buchungsfilter bleiben beim Entfernen des Einzelfilters erhalten.

Die Gestaltung von Historien, Dialogen, Zeitzonenauswahl und Aktivitäten sowie fachliche Korrekturen bei Privatbuchungen bleiben eigene Folgepakete. Für Schritt 1 keine Änderung am API-Vertrag, Schema oder Buchungsrecht einplanen. Den Wert „Letzte Ausführung“ in einem späteren Listenpaket fachlich definieren und gegen echte Buchungsdaten prüfen.

## Voraussichtliche Dateien

| Pfad | Änderung |
| --- | --- |
| `apps/web/src/app/accounts/accounts.routes.ts`, `apps/web/src/app/accounts/account-shell/account-shell.ts` | Kompatiblen Anlege-Einstieg und die aktive Kontoregisterkarte abbilden. |
| `apps/web/src/app/transactions/transactions-page/transactions-page.routes.ts`, `apps/web/src/app/transactions/transactions-page/transactions-page.ts`, `apps/web/src/app/transactions/transactions-page/transactions-page.html`, `apps/web/src/app/transactions/transactions-page/transactions-page.scss` | Listenroute und Untertabs verknüpfen, Detailauswahl ableiten und mobilen Wechsel erhalten. |
| `apps/web/src/app/transactions/transactions-page/toolbar/transaction-toolbar.html`, `apps/web/src/app/transactions/transactions-page/toolbar/transaction-toolbar.ts` | Einzelfilter anzeigen und gezielt entfernen. |
| `apps/web/src/app/transactions/state/transaction-page.state.ts` | Einzelfilter nur für den Request anwenden. Gewöhnliche Filter im Store behalten. |
| `apps/web/src/app/accounts/recurrences/recurrence-navigation.ts`, `apps/web/src/app/accounts/recurrences/recurrence-list.component.ts`, `apps/web/src/app/accounts/recurrences/recurrence-list.component.html`, `apps/web/src/app/accounts/recurrences/recurrence-list.component.scss` | Gemeinsame Listenziele, Zeilenauswahl sowie Rückkehr mit Filtern und Scrollposition. |
| `apps/web/src/app/accounts/recurrences/recurrence-create.component.ts`, `apps/web/src/app/accounts/recurrences/recurrence-create.component.html`, `apps/web/src/app/accounts/recurrences/recurrence-edit.component.ts`, `apps/web/src/app/accounts/recurrences/recurrence-detail.component.html` | Ziel nach bestätigtem Anlegen, Abbrechen und Schließen anpassen. Fehlermeldungen, Wiederaufnahme und Detailaktionen aus dem Ist-Bestand erhalten. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.ts`, `apps/web/src/app/accounts/recurrences/recurrence-detail.component.scss` | Rückkehr zur Listenroute und vorhandene Fokusübernahme am PrimeNG-Button erhalten. |
| `apps/web/tests/e2e/recurrence-list.spec.ts`, `apps/web/tests/e2e/recurrence-create.real.spec.ts`, `apps/web/tests/e2e/recurrence-detail.real.spec.ts`, `apps/web/tests/e2e/recurrence-v25-interop.real.spec.ts` | Bestehende Navigationsfälle weiterverwenden. Neue Route, Einzelfilter-Rückkehr sowie bisherige Einstiege absichern. |
| `apps/web/tests/e2e/recurrence-list.real.spec.ts`, `apps/web/tests/e2e/recurrence-v26-ux.real.spec.ts`, `apps/web/tests/e2e/recurrence-lifecycle.real.spec.ts` | Betroffene Erwartungen an Schließen, Rückkehr und direkte Auswahl nach dem Anlegen anpassen. |

## Abnahme für diesen Schritt

- Liste, Detail, Verlauf, Versionen, Formular und vorhandene Zuordnungs- und Löschwege über alten und neuen Einstieg erreichen. Direktlinks aus Buchungen, Monat und Kontoaktivität gegen ihre bisherigen Ziele vergleichen.
- Echten Speichervorgang in der isolierten Testumgebung prüfen. Bei bestätigtem Erfolg neue Vorlage im Detail sehen. Bei Fehler und unbestätigtem Ausgang Status und Rückkehrweg prüfen.
- Tastatur, Zeilenmenü, Browser-Zurück, Kontowechsel, Filter, Scrollposition und Einzelfilter-Reset prüfen. Desktop und Mobil in hellem und dunklem Theme gegen den Ist-Bestand vergleichen.
- Relevante Browserfälle sowie geänderte Typen, Format und Lint gezielt prüfen. Den Ist/Soll-Abgleich mit allen erhaltenen Elementen und offenen Entscheidungen mitliefern.
