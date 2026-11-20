# Buchungsvorlagen: P03-Vertrag

## D04: reiner Rhythmusrechner

`apps/api/src/services/recurrence-schedule.ts` liefert ausschließlich mathematische Terminkandidaten. `isDue(occurrenceMonth,startMonth,intervalMonths)` prüft die Bindung an den ursprünglichen Startmonat. `listUpcoming({startMonth,intervalMonths,dayOfMonth?},fromMonth,limit=3)` liefert ab einschließlich `fromMonth` drei oder vier Objekte mit `occurrenceKey` und nullable, je Zielmonat begrenztem `dayOfMonth`. Es erhält nur diese Rechenfelder, keinen vollständigen HTTP-/Konfigurationsbody. Ein Januar-Tag31 wird im Februar begrenzt und im März wieder31; ohne Tag entsteht kein Zahlungsdatum.

Intervall1–600 und die übrigen Feldregeln stammen aus den bestehenden Sharedschemas; MonthKey-/UTC-Konvertierungen bleiben kanonisch. Der erste Kandidat wird direkt aus dem Monatsabstand bestimmt, nicht durch Nachlaufen vergangener Termine. Ungültige Eingaben und eine Vorschau außerhalb der unterstützten Jahre1000–9999 werden kontrolliert abgewiesen, statt ein Teilresultat zurückzugeben.

Der Rechner liest weder Clock noch Kontozone und hat keine DB-, Auth-, Activity- oder Netzwerkabhängigkeit. Spätere Consumer müssen den verbindlichen Kontomonat übergeben und Aktivität, sparse Skipzustände, Betrag und Rechte selbst einordnen. Späte Bankzahlung oder Reaktivierung dürfen den Startanker nicht umdeuten. D04 verdrahtet keine Route, aktiviert kein Ensure und erzeugt keine Daten/Events. [Aktueller D04-Nachweis und Abnahmegrenzen](../agents/runs/D04.md); IT-05/07/08/09 hier nur rechnerische Teilnachweise, volle Fach-/UI-Nachweise erst V08/V11.

16.11.2026, ergänzt um den laufenden P04-Anschluss am17.11.2026. Grundlage: Originalplan01 P03/25.P03, maßgeblich §§53–61/DEC-0052; Originalquellen und Hash im [Plan](../agents/runs/P03-plan.md). Beschlossene Fachfragen werden technisch konkretisiert. Spätere Recurrence-Fachactions bleiben gesperrt; die getrennte P04-Abnahme steht im [Run](../agents/runs/P04.md).

## Status und kanonische Quellen

Implementiert ist ausschließlich der autorisierte GET `/api/accounts/:accountId/recurrence-availability`. Er liefert `{ "implemented": false, "enabled": false, "autoEnsureEnabled": false }`. Globale JWT-/Maintenance-Prüfung und Accountkontext gelten. Der gesamte neue Namespace `/api/accounts/:accountId/recurrences` ist danach zentral mit404/`RECURRENCE_NOT_AVAILABLE` gesperrt, einschließlich Ensure. Keine Umgebungsvariable kann fehlende Domainimplementierung aktivieren. Legacy `/api/recurrences` behält seine P02-Schutzregeln; diese Altroute aktiviert keine MVP-Ensure-Funktion.

`@tobu/contracts/recurrence-mvp` ist die gemeinsame Zod-/TypeScript-Quelle. `recurrenceMvpSchemas` und `recurrenceMvpOperations` definieren geplante Bodies, Queries, Responses, Rollen und Erfolgsstatus. Der bestehende Generator veröffentlicht daraus OpenAPI-Components und `x-tobu-planned-recurrences`, ausdrücklich keine implementierten Fach-Paths. Nur der echte Availability-GET steht im aktiven Endpointregister. Positive JSON-Beispiele: `packages/contracts/tests/recurrence-mvp-examples.mjs`; negative Proben: gleichnamiger Test. Schemaübergreifende Datenbankregeln sind zusätzlich im späteren transaktionalen Service zu prüfen; OpenAPI kann Zod-Refinements nicht vollständig ausdrücken.

## Felder, Identitäten und Zustände

| Objekt | Vertrag / Invariante |
| --- | --- |
| Root | Account-ID, Aktivität, `mutationVersion`, aktuelle Revision, monotoner `nextRevisionOrdinal`, UTC-Erstellungs-/Änderungszeit. CAS-Version ist nicht Revisionsnummer. |
| Konfigurationsrevision | Unveränderliche ID, Ordinal, Account/Root, vollständiger Snapshot, UserActor, UTC-Zeit, nullable `discardedAt`. Neue Konfigurationsänderung erzeugt neuen Snapshot; Lifecycle/Zuordnung ändern nur Mutationversion. |
| Konfiguration | Titel, income/expense, ganzzahlige sichere nichtnegative Cent, gültige Kategorie, shared/private, privater Account-Member als Zahler (registriert oder Gast), Start-MonthKey, ganzzahliges Intervall1–600, optionaler Tag1–31, Notiz. Shared hat Zahlernull. PATCH validiert nach Merge nochmals den vollständigen Snapshot. |
| Occurrence | Sparse eindeutiger Slot `(accountId, recurrenceId, occurrenceKey)`, unveränderliche `sourceRevisionId`; Auflösung generated/manualLinked mit finanziellem Parent oder skipped/intentionallyReleased ohne Parent. Virtuelle Vorschau wird nicht persistiert. |
| Parent | Ein bestehender finanzieller Parent, keine zweite Ledgerbuchung. `origin` und `generatedFrom` bleiben unveränderlich. `currentAssignment` kann davon abweichen odernull sein; Split-Kinder sind keine eigenständigen Vorkommen. |
| Reads | Liste: Root, echte `pendingCount`, nullable `nextDue`, Callerrolle, Cursor. Detail zusätzlich letzte5 persistierte Ausführungen und3 virtuelle Termine; Formularvorschau4. Inaktiv: `nextDue=null`. History mit Monats-/Statusfilter; Revisionen und Kandidaten separat paginiert. Counts zählen keine virtuellen Zukunftstermine. |

Alle Requestobjekte sind strikt; Account und Slot kommen aus dem Pfad, Actor/Trigger/Clock aus vertrauenswürdigem Serverkontext. Foreign Category/Payer/Parent/Revision, falscher Parenttyp, ungültige finanzielle Referenz und Distributionsregeln müssen später unter demselben Account und derselben Transaktion validiert werden. Eine formal gültige ObjectId ist keine Berechtigung.

## D05 – geplante Speicherabbildung nach Implementierungs-GO

Neue Collections `recurrence_roots`, `recurrence_revisions`, `recurrence_occurrences` sind getrennt von Legacy-`recurrences`. Der Root speichert `currentRevisionId`, nicht einen zweiten veränderlichen Konfigurationssnapshot. Revisionen speichern die vollständige P03-Konfiguration; nur `discardedAt` ist kontrolliert veränderbar. `nextRevisionOrdinal` steigt monoton, IDs/Ordinal werden nie wiederverwendet. Occurrences speichern ihre ursprüngliche `sourceRevisionId` und nullable `parentTransactionId`. Zustände generated/manualLinked benötigen einen Parent; skipped/intentionallyReleased benötigen null. Unique-Indizes schützen Root/Ordinal, Root/MonthKey und die Parentreferenz unabhängig vom Accountfeld.

Transaction erhält optional `provenance` nach dem P03-Vertrag. Altbestand bleibt ohne dieses Feld; `recurrenceId` behält seine Legacy-Bedeutung. Herkunft `origin/generatedFrom` bleibt unveränderlich; `currentAssignment` darf sich durch spätere explizite Commands ändern. Eine partielle Unique-Zuordnung schützt auch die Transaction-Seite. Split-Kinder dürfen keine Provenienz tragen. Cross-Collection- und Account-/Kategorie-/Memberreferenzen sind zusätzlich unter derselben späteren Domaintransaktion zu validieren; Mongo-Validatoren sind keine Fremdschlüssel. D05 aktiviert keinen Domainwriter.

Down ist nur zulässig, wenn alle drei neuen Collections leer sind und keine Transaction ein `provenance`-Feld trägt. Sonst Ablehnung vor DDL; kein historisches Backup über zwischenzeitliche Finanzdaten. Legacy-Dokumente und Activity-Schema werden nicht verändert. Implementierung und tatsächliche Abnahme folgen im D05-Run; diese Abbildung allein ist kein PASS.

## Kalender und Scheduler

`@tobu/contracts/calendar` bleibt allein kanonisch: `occurrenceKey`/Start-/Filtermonate sind `YYYY-MM`; finanzielle Responsemonate UTC-Monatsanker. `bookDate` ist BankDate als ISO-UTC-Mitternachtscarrier, kein lokalisierbarer Zeitpunkt. Echte Auditzeiten sind UTC-Instant. Oktober-Vorkommen, im November gebucht: Slot bleibt Oktober, finanzieller Monat folgt November-BankDate. Kein Datum aus Vorschau ohne Zahlungstag erfinden; Tag31 wird je Zielmonat begrenzt, Rhythmus bleibt am Startanker.

P04 ergänzt Account-IANA-Zone, Default `Europe/Berlin`, Owner-only Create/Change und Altbestandsmigration. Der gemeinsame Vertrag `@tobu/contracts/account-time-zone` enthält `effectiveZone`, nullable `pendingZone`/`effectiveAtUTC` als Paar und Account-CAS-Version. Der P03-Namespace exportiert diese Zonenquelle weiter. Bei einer Änderung wird im effektiven Kontokalender der nächste MonthKey T bestimmt; die spätere der lokalen Startgrenzen desselben T in alter und gewünschter Zone ist die UTC-Grenze. Ein mehrfach vorkommender lokaler Monatsanfang nimmt den frühesten gültigen Instant, eine Lücke den ersten gültigen Tagesbeginn. Jede neue Intention bestimmt effektive Zone/CURRENT aus dem aktuellen Snapshot neu und berechnet die Grenze erneut. Letzter Pendingwunsch ersetzt vorherigen, Wunsch der effektiven Zone hebt ihn auf. No-op nur bei unverändertem vollständig neu berechnetem Tupel oder Wiederholung derselben gebundenen Intention; auch eine geänderte Grenze wird protokolliert. Beispiel Berlin→New York geplant für1.Nov04Z: ein neuer gleicher Zonenwunsch um1.Nov01Z berechnet bereits die Dezembergrenze. Überfällige Grenzen werden vor neuen Writeentscheidungen berücksichtigt; CURRENT läuft nie rückwärts. GET/Preview materialisieren nichts. P04 prüft echte Account-Schreibkonflikte, UTC/DST und LostReply; tatsächliche Ensure-/Parent-/Occurrence-Races bleiben zusätzlich D07. Belegte P04-Abnahme siehe P04-Run, kein rückwirkender P03-Nachweis.

| Aktion / Zustand | Geplantes Ergebnis |
| --- | --- |
| Ensure | Nur CURRENT aus Serverclock und wirksamer Accountzone; kein Backfill, keine Zukunft. Pro Root/Slot genau ein wahrer Ausgang created/existing/skipped/released/blocked/error. No-op erzeugt kein Event. |
| Create/Edit/Activate/Discard wird CURRENT fällig | Explizite create/skip-Wahl, falls notwendig; fehlende Wahl422. Bestehender Pending bleibt bei Edit unverändert; Konflikt sichtbar statt zweiter Parent. |
| Deactivate | Bestehende Pending/Booked/Links bleiben; keine neue automatische Ausführung, kein fiktiver nächster Termin. |
| Skip | Generierten Pending nur nach nötiger Warnung/Bestätigung entfernen, Skip speichern; booked nicht überspringen. Zukunft bleibt ohne Transaction. |
| Unskip/Unlink/Reassign gibt CURRENT frei | Explizites generate oder release; release persistiert `intentionallyReleased`, damit Ensure nicht sofort nacherzeugt. Historisch kein Backfill; Zukunft bleibt virtuell. |
| Link/Reassign | Bestehenden manuellen Parent bewusst zuordnen; redundante generierte Pending nach Bestätigung entfernen. Finanziellen Inhalt und unveränderliche Herkunft erhalten. Ziel-CAS ebenso prüfen; kein Parent doppelt belegt. |
| Generated booked unlink | Verknüpfung lösbar, finanzielle Buchung und `generatedFrom` bleiben. Auf aktuellem Slot explizite Freigabewahl; Herkunftsreferenz bleibt Lösch-/Discardblocker. |
| Manual-linked Parent löschen | Referenz und Slot im selben Vorgang bereinigen; kein verwaister Zeiger und keine stille aktuelle Regeneration. |

Unbekannter erwarteter Betrag0 erzeugt einen ausdrücklich offenen Platzhalter. D-10 verlangt beim Buchen dieses Platzhalters einen positiven tatsächlichen Betrag; dies hängt am unveränderlichen Quellsnapshot, nicht an einer allgemeinen Änderung der bestehenden0-Cent-Transaction-Regel. `RecurrenceBook` ist die geplante Erweiterung des bestehenden Transaction-PATCH: tatsächliche BankDate/Cent, optional `useActualAmountForFuture` plus `expectedRecurrenceVersion`. Keine parallele Bookingengine. Optionale Vorlagenübernahme erzeugt neue Revision, berührt andere Pending/Booked nicht; Fehler oder Teilresultat niemals als vollständigen Erfolg melden.

## Rollen, Revision-Discard und FullDelete

Owner und aktive berechtigte Member dürfen gewöhnliche Fachaktionen und Reads ausführen. Nur Owner darf FullDelete oder letzte Revision verwerfen, einschließlich Preflight. Globaler Admin erhält keinen privaten Kontozugriff; fremde/unbekannte Accounts gleichermaßen404. Rollen-/Referenzschutz erneut im atomaren Write prüfen, auch bei zwischenzeitlichem Entzug.

Discard betrifft ausschließlich die letzte aktuelle Revision und erfordert mindestens eine vorherige gültige Revision. Frühere Revision wird direkt aktuell, kein Restore-Snapshot. IDs/Ordinal werden niemals wiederverwendet. Entfernbare generierte Pending nach Vorschau bestätigen; skipped bleibt mit ursprünglicher Quellrevision erhalten. Die verworfene Revisionsidentität bleibt als unveränderlicher Tombstone auflösbar, aber darf nie aktuelle Revision werden. Booked, manuell verknüpfte Pending/Booked sowie geschützte Herkunftsreferenzen blockieren Discard. Aktuelle Fälligkeit erfordert ausdrückliche Wahl.

FullDelete entfernt Root, zugehörige Konfigurationen, entfernbare rein generierte Pending und Slots/Skips nur nach exaktem Preflight/CAS/Bestätigung. Booked oder manuell verknüpfte Zahlung (auch Pending), geschützte Finanz-/Herkunftsreferenzen blockieren. Warnung listet manuell geänderte generierte Pending. Kein Delete-Receipt, keine fremde Rekonstruktion: wiederholtes DELETE nach bestätigtem Erfolg404. Activity einschließlich `recurrence.deleted` bleibt lesbar; gelöschtes Subject zeigt neutralen Text ohne kaputte Deep-Link-Kette.

## HTTP, CAS, Proof und Fehlerbehandlung

Das accountgescopte Endpointinventar enthält CRUD, preview, history, revisions, activate/deactivate, ensure-current, skip/unskip, link-candidates/link/reassign/unlink, delete-preview und latest-discard-preview/discard. Exakte Methoden, Pfade, Query-/Body-/Response-Schemanamen und200/201/204 stehen maschinenlesbar in `recurrenceMvpOperations`. Zone ist spätere Erweiterung des bestehenden Accountvertrags; Booking des bestehenden Transactionvertrags.

`expectedVersion` bezeichnet Root-`mutationVersion`, `target.expectedVersion` zusätzlich den Zielroot. `commandId` ist stabile UUID einer Nutzerintention, keine Berechtigung und kein zweiter Receiptstore. Der Anschluss muss bestehende Creation-/Mutation-Proofs wiederverwenden:428-Aushandlung ohne Writes, Proof gebunden an User/Pfad/Body/Version. Bei LostReply denselben Proof und dieselbe Intention bewahren, autorisiert zurücklesen; nie mit neuer Identität blind wiederholen. Kein generischer neuer Commandbus. Ensure wird über Unique-Slot und pro Root atomare Transaktion idempotent; ein Batch darf unabhängige Einzelresultate enthalten. Wiederholung eines echten No-op:0neue Events. Domainmutation, CAS und alle zugehörigen Eventintents committen gemeinsam oder gar nicht.

| Status | Bedeutung und Consumerverhalten |
| --- | --- |
|400 | Bestehende Transport-/Syntaxfehler bleiben erhalten; keine globale Umdefinition. |
|401 | JWT ungültig/abgelaufen oder User gesperrt; Sessionfluss starten, keine Writes wiederholen. |
|403 | Bekannter Account, fehlende Aktionsrolle; Aktion sperren und Kontext aktualisieren. |
|410 | Bestehender Mutation-Proof referenziert gelöschte Ressource; neutral entfernen, keine Rekonstruktion oder blinde Neuanlage. |
|404 | Fremd/unbekannt/gelöscht oder P03 nicht verfügbar; neutral zurück, keine Existenz verraten. |
|409 `VERSION_STALE` | CAS/Slotkonflikt; neu laden und bewusste Entscheidung, nicht blind retry. |
|410 | Bestehende Proof-/Deletegrenze bestätigt zwischenzeitliche Löschung; neutraler Readback. |
|422 | Ungültige Konfiguration/Referenz/Choice/finanzieller Blocker; Feld-/Fachmeldung, Draft bewahren. |
|428 | Bestehende writefreie Proof-Aushandlung; exakt denselben gebundenen Request fortsetzen. |
|503 `COMMIT_UNKNOWN` / `MAINTENANCE` | Ergebnis unbekannt/temporär blockiert; kein Erfolg vortäuschen, Readback und vorhandenen Proof verwenden. |

Fehlercodes/Safe-Message-Envelope sind geplant in `RecurrenceError`; vorhandene Auth-/Proof-/Maintenance-Responses behalten ihre bestehende Form. Netzwerkfehler bewahren Draft/Intention; Mehrfachklickschutz ist UX, keine Serveridempotenz.

## Activity und Testdesign

Einzige Activityquelle bleibt `@tobu/contracts/activity`: P03 hatte44 Codes einschließlich12 Recurrencecodes; P04 ergänzt `account.timezone.changed` als45. Code mit UserActor/UserAction. Subject/Actor/Trigger/Correlation/UTC-Schema und Serverwriter bleiben zentral. `RecurrenceActivitySchema` schränkt dieses bestehende Envelope ein, dupliziert es nicht. Menschenaktion nutzt authentifizierten UserActor; automatische Generation SystemActor plus erlaubten Trigger/Initiator. Passive Reads, Preview, Fehler, Rollback und No-op:0Events. Details und Eventcode-Zuordnung bleiben im zentralen Katalog. Neue Domainaktionen müssen die Plattformgarantien später erneut beweisen.

Vollständige phasenbezogene IT-/E2E-/GUI-/Event-/TZ-Zuordnung und tatsächlich ausgeführte P03-Prüfungen stehen im [Run](../agents/runs/P03.md). P03 beweist Schema- und Sperrverhalten; spätere Persistenz-, Finanz-, Race- und UI-Gates bleiben ausdrücklich NOT-RUN.

## D07 – aktuelles Ensure (Implementierung in Abnahme)

D07 ergänzt einen serverseitigen Service für genau den aktuellen MonthKey. Er bleibt bis zu einer eigenen Produktfreigabe außerhalb des öffentlichen Recurrence-Namespaces; der HTTP-Adapter unter `/api/_test/recurrences` wird nur bei `NODE_ENV=test` und dem ausdrücklichen `TOBU_TEST_ENABLE_D07=1` gemountet. Die bestehende P03-Availability bleibt `implemented=false`, `enabled=false`, `autoEnsureEnabled=false`.

Jeder fällige Root wird in einer eigenen Transaktion verarbeitet. Parent-Transaction, Occurrence, User-/Account-Serialisierung und genau ein `occurrence.generated`-Event committen gemeinsam. Es gibt kein accountweites Summen-Event. Events desselben Ensure-Aufrufs teilen eine serverseitige Batch-ID; sie ist innerhalb dieses Aufrufs retrystabil, aber getrennte Ensure-Aufrufe erhalten getrennte Batch-IDs. Ein späterer Rootfehler löscht keine bereits abgeschlossenen Roottransaktionen: Der Response weist den betroffenen Root als `error/ROOT_FAILED` aus und enthält die Ergebnisse vorheriger Roots. No-op, Skip, Release, Blockade und Fehler erzeugen kein neues Event.

Existing-/No-op-Ergebnisse verlangen eine erneute Caller-, User- und Membershipprüfung im Snapshot. Existierende Slots werden gegen SourceRevision, Parent-Account/Root, Assignment, Generated-Provenienz und Kategorie-/Zahlerreferenzen geprüft. Beschädigte Verknüpfungen werden `blocked` gemeldet, nicht still repariert. DEC-0036 gilt: Vorlagennotizen werden nie in die Finanzbuchung kopiert. Die Run-Abnahme muss echte isolierte ReplicaSet-Proben für Autoritätsentzug, P04-/Root-/Revision-/Skip-/Release-Races, Commit-Reply-Verlust und Prozessabbruch belegen; ein Throw-Hook allein beweist keinen Crash-Rollback.
