# D07 – Plan für genau ein aktuelles Vorkommen

**Implementierungs-GO erhalten.** Dieser Plan wird fortgeführt; Umsetzung und Abnahme erfolgen ausschließlich für D07. Keine Commits, Produktaktivierung, Veröffentlichung oder Folgephase.

**Ausgang:** Branch `feature/recurrences_2`, HEAD laut Commit `e456a2488c7cb2c9ca9c05c1ccfb78662ab72be2`; Arbeitsbaum nach dem Nachweis-/D06-Dokumentationscommit voraussichtlich sauber, vor Umsetzung erneut prüfen. Letzter Commit enthält D04-/D05-Implementierung und D04-/D05-/D06-Abschlussdokumente. D04 und D05 sind unabhängig A/Q PASS auf den jeweils dokumentierten Dirty-Prüfständen; D06-Legacy-Migration ist gemäß Nutzerklarstellung N/A. Diese historischen Prüfungen belegen nicht automatisch die Commit-SHA. Keine Push-/Merge-/Deploymentfreigabe.

## Was D07 leisten soll

Wenn ein berechtigter Aufrufer das aktuelle Konto verarbeitet, darf eine aktive und diesen Monat fällige Vorlage höchstens **ein** aktuelles Vorkommen und eine zugehörige generierte Parent-Pending-Buchung erhalten. Bereits gebuchte, verknüpfte, übersprungene oder absichtlich freigegebene Slots bleiben unverändert. Inaktive oder aktuell nicht fällige Vorlagen erzeugen nichts. Vergangene Monate werden nie nachgeholt, zukünftige Vorschautermine werden nicht gespeichert.

Alle beteiligten Datenbankänderungen und das passende Activity-Event committen gemeinsam oder gar nicht. Wiederholung und parallele Requests liefern denselben bestehenden Zustand, ohne zweite Buchung oder neues Event. Kontozeitzone und Servermonat folgen dem abgenommenen P04-Vertrag. Das öffentliche Feature bleibt standardmäßig deaktiviert; ausschließlich isolierte Tests dürfen den Pfad einschalten. D07 implementiert keinen allgemeinen Scheduler und keine UI.

## Vorgehen

1. **Vorbereitung einmal bündeln:** Commit/Dirtystand und D04–D06-/P02/P03-/H08-/E09-Abhängigkeiten prüfen. D06-N/A als Nutzerentscheidung verwenden. D05-Modelle, P03-Contracts und vorhandene Transaktions-/Activity-Writer gegen den tatsächlichen HEAD abgleichen; keine alte Route reaktivieren.
2. **Eine accountgebundene transaktionale Ensure-Operation:** aktuellen MonthKey serverseitig aus dem wirksamen P04-Zustand bestimmen. Pro Root/Slot `isDue` aus D04 nutzen. Referenzen (Account, Kategorie, Zahler, Revision und Parent) innerhalb derselben Session prüfen. Unique-Indizes sind die letzte Konkurrenzsicherung, nicht Ersatz der Berechtigungs-/Referenzprüfung.
3. **Alle bestehenden Ausgänge ausdrücklich behandeln:** fällige Lücke → genau eine Occurrence plus Parent-Pending; vorhandener Pending/Booked/Link/Skip/Release → bestehender Zustand ohne Duplikat; inaktiv/nicht fällig → No-op. CAS/Unique-Konflikte kontrolliert auflösen oder sicher erneut lesen. Jede falsche Referenz und jeder Konflikt lässt weder Teilbuchung noch Teil-Event zurück.
4. **Activity atomar koppeln:** nur tatsächlich neu erzeugte Buchung emittiert genau ein `occurrence.generated` mit Systemactor und `account_open`-Trigger samt optional separat dokumentiertem Initiator. No-op, Retry, 401/403/409/422 und Abbruch emittieren keines. Bestehenden zentralen Writer und E09-Vertrag verwenden.
5. **Tests erst schichten:** gezielte Service-/API- und ReplicaSet-Tests mit echten isolierten DBs, parallelen Requests, WriteConflict, verlorener Commitantwort sowie Abbruch zwischen Domainwrite und Eventinsert. Vor dem Vollgate Befunde bündeln und unabhängigen Vorabreview einholen. Nach erfolgreicher gezielter Runde ein vollständiger `quality:full`-Lauf und unabhängiger Schlussreview; A/Q getrennt bewerten.

## Vorgesehene Dateien

Die Dateipfade sind eine begründete Planung. Nach dem tatsächlichen Diff und vorhandenen Writer-/Routermustern vor der ersten D07-Änderung ergänzen, falls ein anderer konkreter Pfad nötig ist.

| Datei | Geplante Änderung | Warum |
| --- | --- | --- |
| `apps/api/src/services/recurrence-ensure.ts` | P04-CURRENT, Autorität auf Schreib-/Lesepfaden, vollständige Slot-/Parent-/Revisionsprüfung, No-Notes-Regel, pro-Root-Ergebnisse und retryfeste Eventbatch-ID. | D07-Fachvertrag und alle sechs Vorabreview-Findings. |
| `apps/api/src/routes/recurrence-ensure-test.ts`, `apps/api/src/server.ts` | Test-only-HTTP-Adapter mit kontrollierten Autoritäts-/Crash-Hooks; nur explizit in isolierten Tests gemountet. Produktpfade bleiben gesperrt. | Echte HTTP-/Race-Nachweise ohne vorgezogene Produktexponierung. |
| `apps/api/tests/fixtures/activity-stack.mjs` | API-AppName und kontrollierte Mongo-/Prozess-Testoptionen bereitstellen. | Vorhandenen ReplicaSet-Starter wiederverwenden. |
| `apps/api/tests/integration/recurrence-ensure.test.mjs` | Pending/Booked/ManualLinked/Skip/Release/korrupte Slots, P04-/Membership-/Root-/Revision-/Skip-Races, Teilfehler, LostReply und echten Prozesscrash prüfen. | Offene D07-Q-Lücken schließen. |
| `apps/api/tests/integration/p03-contract-gate.test.mjs` | Availability und alle geplanten Produktpfade weiter fail-closed prüfen. | Testadapter verändert den P03-Produktgate-Vertrag nicht. |
| `packages/contracts/src/recurrence-mvp.ts`, Contract-Beispiele und -Tests | `ROOT_FAILED` pro Root im bestehenden Ensure-Responsevertrag ausdrücken und positiv/negativ prüfen. | Bereits committete Rootresultate bei späteren Teilfehlern korrekt übergeben. |
| OpenAPI-Generator und vorhandenes generiertes OpenAPI-Artifact | Schemaänderung nach bestehendem Generatorweg regenerieren. | Contract und OpenAPI konsistent halten. |
| `docs/architecture/recurrence-contract.md` | Partial-Resultate, Eventbatch und Test-only-Grenze dokumentieren. | Architekturvertrag an die Implementierung anpassen. |
| `docs/agents/runs/D07.md`, `docs/agents/runs/D07-evidence/` | Quellen-/Dirtybindung, tatsächliche Gates/Exits, Testmatrix und unabhängige Reviews nachweisen. | Ein Run-Artefakt für D07. |

## Pflichtbelege und Grenzen

Original D07 verlangt IT-06/10/11/12/17/39 im jeweiligen Umfang, echte Mongo-ReplicaSet-/HTTP-Konkurrenz und `quality:full`. Q prüft insbesondere atomare Domain-/Eventwrites bei WriteConflict, Commit-Antwortverlust und kontrolliertem Prozessabbruch, DB-Readback für Parent/Split/Occurrence/Event, genau ein Event bei neuer Erzeugung sowie null Writes/Events bei No-op oder Fehler. R-EV-04/05/16 und passende EIT-09–13-Belege gegen aktuelle Schnittstellen/SHAs prüfen. Historische PASS-Werte aus D04/D05/D06 oder getrennten Branches nicht als D07-Nachweis übernehmen.

P04-Kontozone und deren Owner-/CAS-/DST-/Monatsgrenzen bleiben maßgeblich; D07 muss tatsächliche Ensure-Races mit P04-Zonenwechseln berücksichtigen. D06-N/A entfernt keine Negativtests für manipulierte/fremde Referenzen. `recurrence.generated`/Legacyroute nicht als neue MVP-Funktion aktivieren. Keine zukünftigen Termine materialisieren, keine manuelle Bestandsmigration, kein FullDelete, Edit/Revision-Command oder UI in D07 hineinziehen.

DB-/API-Tests ausschließlich auf kurzlebigen isolierten lokalen Testdatenbanken. Vor teuren Läufen Wirkungskette und Fixtures komplett abgleichen. Bei zwei fehlgeschlagenen Korrekturen derselben Ursache oder zweitem fehlgeschlagenen/abgebrochenen Vollgate vor jeder weiteren kostspieligen Schleife Diagnose sichern, verbesserten Ablauf plus Alternative vorlegen und Prozessentscheidung des Nutzers abwarten.

**Maßgebliche Originalquelle:** Original01 §§D07, 21, 25.D07 und neuere §§53–61; SHA256 `f92fd310aad93b6c17520c3f149bedcb09e14a8cbc6fbb1f4cc520ca7e18c2ca`. Ergänzend P03-Vertrag, P04-Abnahme, D05-Abnahme und D06-N/A. Vor Implementierung den tatsächlichen Router-/Featuregate-/Writerbestand prüfen; bei fehlender sicherer Voraussetzung STOP dokumentieren statt Legacy-Endpunkt zu öffnen.

## Umsetzungsstand und Prozesskontrollpunkt

`GO D07` ist erteilt. Die Implementierung startete auf Branch `feature/recurrences_2`, HEAD `e456a2488c7cb2c9ca9c05c1ccfb78662ab72be2`, dirty. Der erste fokussierte API-/ReplicaSet-Pfad und der nur explizit gemountete Testadapter sind umgesetzt; die öffentliche Feature-Sperre blieb geschlossen.

Der unabhängige Vorabreview hat sechs bestätigte Pflichtpunkte gefunden; sie sind in [D07-Run](D07.md) und [Reviewbefund](../../../../tobu-finance-support/agent-runs/D07/evidence/pre-review.md) dokumentiert. Der Nutzer hat die gebündelte Korrektur beauftragt. Vor `quality:full` werden Contract-, Fach- und Konkurrenzproben gemeinsam ergänzt; danach folgen unabhängiger Diffreview und gezielte Prüfungen. **Noch kein D07-A-/Q-PASS.**
