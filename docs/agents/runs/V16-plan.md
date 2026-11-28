# V16 – Vollständige Ausführungshistorie

**Ausgangspunkt:** `feature/recurrences_2` auf `e7f5e2db5c1804cca0640ba930f1d2b39018fe11`, vor dem Plan sauber. V11, V14 und [V15](V15.md) sind abgenommen. Der Nutzer hat die Umsetzung mit `GO V16` freigegeben.

**Fachliche Grundlage:** Originalplan 01, V16 und §25.V16, Datumsvertrag §59 und Einzel-GO §61. SHA-256 wie im Quellenindex: `F92FD310AAD93B6C17520C3F149BEDCB09E14A8CBC6FBB1F4CC520CA7E18C2CA`. Ergänzend gelten [UC-R09 und E2E-05](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md) und [UI §0B.4 und GUI-07](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md).

## Ziel

Im Vorlagendetail sieht der Nutzer die letzten fünf echten oder ausgesetzten Ausführungen. „Alle anzeigen“ öffnet den vollständigen Verlauf mit zunächst 20 Einträgen pro Seite. Ein im November gebuchter Oktobertermin zeigt beide Monate sowie das echte Bankdatum getrennt. Erwarteter Betrag und Fälligkeit stammen aus der damaligen Quellrevision. Istbetrag und tatsächliches Datum kommen aus der verknüpften Hauptbuchung. Auch ein ausgesetzter Termin ohne Buchung bleibt verständlich. Zustand, Herkunft, Revision und vorhandene Aktionen sind an Detail und Verlauf konsistent.

## Umsetzung

1. Konto, Vorlage, Zeitraum, Status und Quelle vor der Seitengrenze anwenden. Der geplante Monat ist pro Vorlage eindeutig und reicht als Seitenschlüssel. Cursor gelten für genau ein Konto, eine Vorlage, eine Sortierung, eine Seitengröße und einen Filtersatz. Seite, Trefferzahl und verknüpfte Daten verwenden denselben Datenstand. Die Revisionshistorie behält ihre Seitennavigation.
2. Verlauf und letzte fünf aus derselben Zeilenprojektion liefern. Alte und weiter referenzierte verworfene Revisionen bleiben lesbar. Die Activity-Zuordnung bleibt accountbezogen und verwendet belegte Herkunft. Das Ansehen des Verlaufs schreibt weder Buchungen, Vorkommen noch Events.
3. Bestehende Filter und Navigation ergänzen. Einen leeren Verlauf von einer leeren Filtertreffermenge unterscheiden. Links führen zur Hauptbuchung, und Aktionen verwenden die bestehenden V14/V15-Pfade. Manuelle Zuordnungen aus vorhandenen Daten sind lesbar. Das Anlegen oder Ändern solcher Zuordnungen gehört zu V20/V21.

## Voraussichtlich betroffene Dateien

| Datei                                                                                                                                                                                                                      | Geplante Änderung                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/services/recurrence-detail.ts`                                                                                                                                                                               | History-Abfrage, Seitencursor und gemeinsame Projektion für Detail und Verlauf.                                           |
| `apps/api/src/routes/recurrence-detail.ts`                                                                                                                                                                                 | Erweiterte Abfrageparameter und unveränderten Konto-Zugriff prüfen.                                                       |
| `packages/contracts/src/recurrence-mvp.ts`, `apps/api/docs/openapi.yaml`                                                                                                                                                   | Filter, Sortierung, Trefferzahl und Verlaufsspalten gemeinsam beschreiben. OpenAPI neu erzeugen.                          |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.service.ts`                                                                                                                                                       | Query- und Response-Vertrag für die Seite übernehmen. Bestehende Pending-Vorschau mit demselben Endpunkt prüfen.          |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.ts`, `apps/web/src/app/accounts/recurrences/recurrence-detail.component.html`, `apps/web/src/app/accounts/recurrences/recurrence-detail.component.scss` | Verlauf, Filter, Sortierung, Seitenwechsel und klare Datum-/Betragsanzeige.                                               |
| `apps/api/tests/integration/recurrence-v11-detail.test.mjs`, `apps/api/tests/integration/recurrence-v14-booking.test.mjs`                                                                                                  | Query, Index, Cursor und Fälligkeit prüfen. Die gebuchte Ausführung nach Discard bis zur Activity-Zuordnung verfolgen.    |
| `apps/web/tests/e2e/recurrence-detail.real.spec.ts`                                                                                                                                                                        | E2E-05 für Detail, Filter, Seitenwechsel und Parent-Link vervollständigen. Bestehenden V11-Mock als Regression ausführen. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.spec.ts`                                                                                                                                                | Neue gezielte Komponentenprüfungen für Anzeige und Bedienung.                                                             |
| `docs/agents/runs/V16.md`                                                                                                                                                                                                  | Abnahme und Quellbindung festhalten. Rohbelege und Manifest im externen V16-Archiv ablegen.                               |

Die Indexdefinitionen für Konto, Vorlage und Monat sowie der eindeutige Slot-Index stammen aus V11. Die Integration prüft den Abfrageplan in beiden Richtungen. Eine Datenmigration ist nicht erforderlich.

## Abnahme

- E2E-05 vollständig und GUI-07 History nachweisen. Fixtures für 0, 5 und mehr als 20 Einträge, beide Sortierrichtungen, kombinierte Filter, tiefe Links, gebuchte Oktober-Ausführung mit November-Bankdatum, Skip und manuell zugeordneten Parent aus dem Testbestand verwenden. Zugriff und fremde Cursor prüfen. Abfragen erzeugen keine Domain- oder Activity-Writes.
- Zuerst gezielte API-, Komponenten- und Realbrowserprüfungen. Desktop und Mobil mit `list-detail-page.png` als Referenz prüfen. Den unabhängigen Schlussreview vor dem Abschlussgate durchführen. Für den Vollgate die in V15 bewährte Einstellung mit zwei Mock-Workern und serieller Integration als Ausgangspunkt verwenden. Pflichtprüfungen und Zeitlimits bleiben erhalten.

**STOP nach V16.** Der Abnahmestand steht in [V16.md](V16.md).

## Diagnose des Lifecycle-Abbruchs

Die temporäre Node-Diagnose bestätigte, dass das allgemeine 120-Sekunden-Limit `workspace setup` während der Datenbankinitialisierung beendet. Die Phasenzeiten sind extern archiviert.

1. In `scripts/verify-phase3.mjs` nur die beiden `setup`-Aufrufe mit einem eigenen Limit von fünf Minuten versehen. Das entspricht dem bereits vorgesehenen Zeitbudget für den Entwicklungsstack. Alle Assertions und die übrigen Zeitlimits bleiben bestehen.
2. In `scripts/lib/processes.mjs` für Aufrufe mit eigener Frist den vorhandenen Prozessbaum-Abbruch nutzen und die Frist im Fehler nennen. In `scripts/tests/tooling.test.mjs` den Timeout mit einem kurzlebigen Testprozess prüfen.
3. Tooling und Lifecycle gezielt prüfen. Wenn beide grün sind, den vollständigen Gate einmal auf demselben Arbeitsstand ausführen. Nachweise im bestehenden V16-Archiv sichern.

## Rücknavigation im Realbrowserfall

`apps/web/tests/e2e/recurrence-detail.real.spec.ts` kehrt nach dem Buchungslink über die Browserhistorie zum Filter zurück. Der Test prüft die exakte Filter-URL und dass dasselbe Dokument aktiv bleibt. Der HTTP-Vertragscheck bleibt aktiv. Anschließend nur den V16-Fall mit echter API und isolierter Docker-Datenbank ausführen. Vor einem weiteren Vollgate folgt der Prozesskontrollpunkt.
