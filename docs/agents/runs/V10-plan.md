# V10 – Vorlagenliste: verständlicher Umsetzungsplan

**Stand:** 20.11.2026
**Arbeitsstand:** Branch `feature/recurrences_2`, HEAD `6cbbc87a22322e6c9d443fa2b5bcc4cb66177c2d`, dirty. V09-Änderungen sind uncommittet und bleiben erhalten.

## Ziel in einfachen Worten

Im bestehenden Bereich **Buchungen** soll es eine Unteransicht für Buchungsvorlagen geben. Nutzer können die Liste durchsuchen, filtern, sortieren und seitenweise durchgehen. Die Navigation behält ihre vier Hauptbereiche; es kommt kein fünfter Haupttab hinzu.

Die Liste zeigt echte gespeicherte offene Buchungen getrennt von bloß kommenden Terminen und offenen Handlungsfällen. Eine inaktive Vorlage erhält kein erfundenes nächstes Fälligkeitsdatum. Reines Anzeigen, Suchen, Filtern und Sortieren darf weder Buchungen noch Aktivitätsereignisse schreiben.

## Voraussetzung und Grenze

Der Originalplan setzt V08 und V09 voraus. V09 hat im aktuellen Arbeitsstand einen unabhängigen Review ohne bestätigte Code-Findings, aber noch keinen vollständigen Abnahmenachweis: Docker-abhängige ReplicaSet-/Realbrowserprüfungen und `quality:full` fehlen. **Vor einem späteren GO zur V10-Implementierung muss V09 deshalb zuerst vollständig abgenommen sein**, sofern der Nutzer die Phasenreihenfolge nicht ausdrücklich ändert.

Dieser Plan ist nur die Planung für V10. Er startet keine Implementierung, Tests oder Folgephase und behauptet keinen A-/Q-PASS.

## Was V10 liefern soll

- Eine Konto-gebundene API-Leseliste mit Pagination, Titel-Suche, Filtern und Sortierung. Ohne gültigen Zugriff auf das angefragte Konto werden weder Vorlagen noch Zähler offengelegt.
- Schnellfilter: Aktiv, Alle, Inaktiv, offene Aufgaben und diesen Monat fällig. Erweiterte Filter: Kategorie, Einnahme/Ausgabe, gemeinschaftlich/privat, Zahler/Mitglied, Intervall und Status.
- Sortierung nach Termin, Name, Betrag, Kategorie, letzter Änderung und offenen Aufgaben. Gleiche Sortierwerte erhalten eine stabile Zweitsortierung, damit Datensätze beim Blättern nicht beliebig springen. Ein fehlender Termin bei inaktiven Vorlagen wird ausdrücklich behandelt.
- Serverseitige Trefferzahl und Pending-Zähler. „2 Pending“ bedeutet zwei tatsächlich gespeicherte offene Buchungen; virtuelle Vorschautermine zählen nicht als Pending. Offene Handlungsfälle werden separat gezählt.
- Such-/Filter-/Sortierzustand in der URL, sichtbare Filterchips und Zurücksetzen. Auf Mobilgeräten bleibt Liste und Navigation benutzbar.
- Ein klar sichtbarer Einstieg „Neue Vorlage“. Zeilenmenüs dürfen nur Aktionen anbieten, die in dieser Phase tatsächlich funktionieren; spätere Aktionen werden nicht als funktionslose Schaltflächen vorgetäuscht.

Vor der Umsetzung werden die bestehenden Status-/Outcome-Werte auf die Begriffe „offene Aufgabe“ und „diesen Monat fällig“ abgebildet. Falls die Originalquellen diese Zuordnung nicht eindeutig festlegen, wird der Punkt als fachlicher STOP dokumentiert statt durch UI- oder Query-Annahmen entschieden.

## Geplante Schritte

1. Nach V09-Abnahme Datenmodell, existierende Konto-Routen, Vertrags-/Availability-Gates, UI 0B und bestehende V08-Erstellung gemeinsam abgleichen. Insbesondere klären, wie die neue Liste in den Buchungen-Unterbereich passt und wie „offene Aufgabe“ gezählt wird.
2. Gemeinsamen Query-/Response-Vertrag festlegen: notwendiger Account, Pagination-Grenzen, Filterwerte, Sortierfelder, Null-Termin-Regel und Zähler. Den bisherigen optionalen/globalen Legacy-GET nicht als Ersatz für den zwingend konto-gebundenen Endpunkt verwenden.
3. Serverseitige Read-Projektion implementieren. Nur notwendige Felder und Counts lesen, stabile Reihenfolge sicherstellen und bei Bedarf Indizes erst nach einer repräsentativen Messung ergänzen. Alle Filter und Counts müssen im selben Konto-Scope bleiben.
4. Angular-Liste, separaten Listen-State und URL-Synchronisierung ergänzen. Filteränderungen laden die passende Seite neu; Zurücknavigation stellt den URL-Zustand wieder her. Laden, leer, keine Treffer und Fehler werden verständlich dargestellt.
5. Gezielte API-, Selector-/State-, Komponenten- und Browserregressionen ergänzen. Danach unabhängiger Read-only-Review, bekannte Findings gebündelt korrigieren und erst anschließend die vorgeschriebenen vollständigen Gates ausführen.

## Voraussichtliche Dateien

| Datei                                                                                                                                                                                              | Zweck                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/routes/recurrence-mvp.ts`                                                                                                                                                            | Konto-gebundene Listenroute an der bereits bestehenden V08-Route ergänzen.                                                                                                              |
| `apps/api/src/services/recurrence-list.ts`                                                                                                                                                         | Neue reine Read-Projektion für Liste, Trefferzahl und echte Pending-/Aufgabenzähler.                                                                                                    |
| `apps/api/src/models/RecurrenceRoot.ts`, `RecurrenceRevision.ts`, `RecurrenceOccurrence.ts`, `Transaction.ts`                                                                                      | Nur lesend verwenden; Schema/Indexänderungen nur, wenn Query-Messung sie begründet.                                                                                                     |
| `packages/contracts/src/recurrence-mvp.ts`, `packages/contracts/src/endpoints.ts`                                                                                                                  | Die vorhandenen P03-List-Query-/Response-Schemas weiterverwenden und um V10-Filter, Sortierung, Zähler und tatsächliche Endpoint-Registrierung ergänzen; keine parallelen DTOs anlegen. |
| `apps/api/docs/openapi.yaml`                                                                                                                                                                       | Generiertes OpenAPI-Dokument aktualisieren.                                                                                                                                             |
| `apps/api/tests/integration/recurrence-list.test.mjs`, `apps/api/tests/unit/recurrence-list.test.mjs`                                                                                              | Isolierte Konto-/Count-/Filter-/Sortier-/Pagination-Prüfungen sowie reine Selector-/Projektionsregeln.                                                                                  |
| `apps/web/src/app/transactions/transactions-page/transactions-page.routes.ts`, `transactions-page.ts`, `transactions-page.html`                                                                    | Vorlagen-Unteransicht unter Buchungen navigierbar machen, ohne einen Haupttab hinzuzufügen.                                                                                             |
| `apps/web/src/app/accounts/recurrences/recurrence-list.service.ts`, `recurrence-list.state.ts`, `recurrence-list.component.ts`, `recurrence-list.component.html`, `recurrence-list.component.scss` | API-Anbindung, Filterzustand, Listenoberfläche und responsive Darstellung. Die genauen State-Dateien werden beim Start mit den vorhandenen NGXS-Mustern abgeglichen.                    |
| `apps/web/tests/e2e/helpers/mocks.ts`, `apps/web/tests/e2e/recurrence-list.spec.ts`, `apps/web/tests/e2e/recurrence-list.real.spec.ts`                                                             | Alle Mock-API-Aufrufe explizit abfangen; echte API-Probe für ACL, Zähler, Filter und Rücknavigation.                                                                                    |
| `docs/agents/runs/V10.md`, `docs/agents/runs/V10-evidence/`                                                                                                                                        | Tatsächliche A-/Q-Ergebnisse und Belege für den späteren V10-Umsetzungslauf festhalten.                                                                                                 |

Die Liste ist eine aus dem aktuellen Dateiinventar abgeleitete Kandidatenliste, keine Behauptung, dass alle Dateien zwingend geändert werden. Nicht betroffene Dateien bleiben unangetastet; zusätzliche Dateien werden im Implementierungsplan vor Änderungen begründet ergänzt.

## Ergänzung nach unabhängigem Review

Der Review bestätigte keine weiteren Produktfehler. Er stellte fest, dass die im Q-V10-Plan vorgesehene isolierte Filter-/Selector-Abdeckung fehlte. Deshalb wird zusätzlich eine gezielte Angular-Komponentenspezifikation für URL-Filter/Chip-Entfernung und eine Selector-Spezifikation für den NGXS-Listenstatus ergänzt. Die Zeilenaktion folgt UI 0B.2 mit einem nativen, tastaturbedienbaren `details`-Menü und der dort vorgesehenen Aktion „Details anzeigen“; spätere Schreibaktionen werden in V10 nicht vorgetäuscht.

## Geplante Abnahme

**A-V10:** GUI-01/02/03; richtige Daten für mehrere Konten und private Zahler; Suche und kombinierte Filter; aktive/inaktive Fälle; sinnvolle leere Zustände; stabile Pagination; echte Pending-Zähler statt virtueller Termine; keine fünfte Hauptnavigation.

**Q-V10:** Isolierte API-Integration für Konto-ACL, Pagination, Filter, Sortierung, stabile Reihenfolge und Counts; Unit-Tests für reine Projektion/Selectoren; Angular-Tests für Filterzustand; Mock-Playwright mit abgefangenen `/api`-Requests; echte API-/Browserprobe für E2E-01/02/04. Vorher/Nachher-Zählung belegt, dass GETs keine Activity-Events erzeugen und fremde Konten auch keine Ereignisdaten offenlegen. Größere Datenmenge zur Query-/Indexbewertung verwenden, aber keine unbelegte feste Laufzeit-SLA erfinden. Danach erforderliche `test:integration`, `e2e:real` und `quality:full` ohne ausgelassene Pflichtgruppen.

## Normative Quellen

- `01_Buchungsvorlagen_Implementierungsplan.md`, externer Originalstand SHA-256 `F92FD310AAD93B6C17520C3F149BEDCB09E14A8CBC6FBB1F4CC520CA7E18C2CA`: V10, GUI-01/02/03, E2E-01/02/04 und Phasenabhängigkeiten.
- `04_Buchungsvorlagen_UseCases.md`, SHA-256 `648FA8E971C4A3BC809C660B6DB2D17D959ABB97CDBCC21A4AAF7766C8057B59`: E2E-01/02/04 sowie Test- und Abnahmekriterien.
- `05_Buchungsvorlagen_UI_Spezifikation.md`, SHA-256 `E022816A0B83BD5D93A745F212B19CF811C6CC06C98FACE920271E65B9AA3892`: GUI-01/02/03 und responsive/URL-Zustände.
- Ergänzend: `AGENTS.md`, `docs/agents/leitfaden-vorlagen.md`, `docs/agents/token-plan.md`, `docs/agents/runs/P02-retrospektive.md` sowie V09-Run und Evidence. Die älteren V09-Angaben „Review offen“ im Runtext sind durch den vorhandenen `V09-evidence/final-review.md` überholt; die fehlende Laufzeitabnahme bleibt offen.

**STOP nach der Planung.** Für V10-Implementierung ist ein eigenes `GO V10` erforderlich; zuvor muss die genannte V09-Voraussetzung geklärt sein.

## Ergänzung nach Status-/Datenmodellabgleich vor Umsetzung

GUI-Spezifikation 0D.1/0D.2 und Use Cases 20 definieren die Zähler genauer: Das Pending-Badge zählt nur echte, verknüpfte Pending-Transactions; Skips und virtuelle Termine zählen nicht. „Offene Aufgaben“ umfasst fachlich relevante ungeklärte Pending aus älteren Vorkommensmonaten und bekannte Link-Konflikte. Reguläre Pending im aktuellen Monat sind keine Mahnung. Für die Liste wird „älter“ anhand des accountbezogenen aktuellen MonthKey und des `occurrenceKey` ausgewertet. Kontozeitzone kommt aus `accountCalendar`; keine lokale Datumsarithmetik.

Der aktuelle Vertrag hat kein separates persistiertes Task-/Konfliktmodell. V10 ergänzt daher keine neue Status-Collection und schreibt beim Lesen nichts. Ein Konfliktzähler darf nur aus bereits gespeicherten, im Domainvertrag erkennbaren Link-/Provenienzkonflikten abgeleitet werden; nicht aus beliebigen Datenbankfehlern oder flüchtigen Ensure-Fehlern. Die konkrete Abbildung wird mit den vorhandenen `RecurrenceOccurrence`-/Transaction-Provenienzregeln abgesichert. Wenn das Modell keinen fachlich autorisierten, reproduzierbaren Konfliktbegriff hergibt, ist genau dieser Zähler vor der Implementierung ein Prozess-STOP statt eine erfundene Regel.

Auch durch die Originale bestätigt: Startfilter ist Aktiv, sofern die URL keinen wiederhergestellten Wert enthält; private-Mitglied-Filter ist nur bei privater Quelle sinnvoll; Suche bleibt auf dem Vorlagentitel (keine Notizsuche); inaktive Vorlagen stehen bei Terminsortierung ohne Termin am Listenende; stabile Gleichstände werden nach Titel und ID aufgelöst.

Der Nutzer hat nach Kenntnis der noch offenen V09-Laufzeitabnahme ausdrücklich `GO V10` erteilt. V09 bleibt separat unvollständig dokumentiert; sein Status wird durch V10 nicht verändert.

### Konkrete Implementierungsentscheidung vor dem ersten Code

Die Quellen konkretisieren die Konfliktanzeige als Hinweis-/Aufgabenstatus, nicht als neuer `Transaction.status`; aktuell fehlen Link-Mutationsendpunkte bis zu den späteren Link-Schritten. V10 leitet deshalb ausschließlich **bekannte und reproduzierbare** Konflikte aus bereits gespeicherten, konto-scoped Vorkommens-/Parent-/`currentAssignment`-Beziehungen ab. Ein gespeichertes generated/manual-linked Pending zählt nur, wenn occurrence und Parent sich gegenseitig auf dasselbe Konto, dieselbe Vorlage und denselben Vorkommensmonat beziehen. Einseitige oder widersprüchliche vorhandene Referenzen sind Linkkonflikte; normale valide Current-Pending und Skips sind es nicht. Alte Pending-Aufgaben werden anhand `occurrenceKey < accountCalendar(...).currentMonth` bestimmt. Es gibt keine neue Task-Collection und keine Schreibwirkung beim Lesen.

Die Abgleichroute bleibt hinter einem eigenen Availability-Feld `listEnabled`, das außerhalb expliziter isolierter Testläufe `false` ist. Damit wird die allgemeine Recurrence-Freigabe nicht geöffnet und die V09-Ensure-Flags bleiben unabhängig. Die neue UI nutzt das Availability-Ergebnis des vorhandenen Account-Resolvers. In Buchungen wird die Vorlagenliste als URL-gesteuerte Unteransicht ergänzt; Formulareinstieg und Abbruch/Rückkehr behalten die erlaubten Filterparameter, keine beliebige Rücksprung-URL.

Ergänzungen der Kandidatenliste nach diesem Datenflussabgleich: `apps/api/src/config/recurrence-features.ts`, `apps/api/src/routes/recurrence-list.ts`, `apps/api/tests/fixtures/activity-stack.mjs`, `apps/api/tests/integration/p03-contract-gate.test.mjs`, `apps/api/tests/unit/recurrence-features.test.mjs`, `apps/web/src/app/accounts/recurrences/account-entry-ensure.service.ts`, `apps/web/src/app/accounts/recurrences/recurrence-create.component.ts`, `apps/web/tests/e2e/helpers/mocks.ts`, `scripts/test-stack.mjs` und die bestehenden Contract-Tests. Im aktuellen P03-Contract existieren bereits `RecurrenceListQuerySchema`, `RecurrenceListItemSchema`, `RecurrenceListSchema` und eine geplante GET-Operation. Vorhandene Verträge werden gezielt erweitert und aktiviert, nicht dupliziert. Pagination bleibt cursorbasiert gemäß diesem Contract; die UI muss mit stabiler Sortier-ID und vor-/zurück-Navigation reproduzierbar blättern können.
