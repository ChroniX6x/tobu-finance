# V08-Plan – Buchungsvorlage anlegen

**V08-Implementierung läuft nach ausdrücklichem GO.** Dieser Plan ist der Scope-Anker; spätere Laufzeitbefunde und Prüfbelege werden im V08-Run dokumentiert.

## Ziel in einfachen Worten

V08 soll es ermöglichen, in einem Konto eine wiederkehrende Buchung anzulegen. Dazu gehören ein vollständiges Formular, die Speicherung über die echte API sowie die ausdrückliche Entscheidung, ob ein im aktuellen Kontomonat fälliger Termin erzeugt oder übersprungen wird. Ein kleines Kategorie-Formular soll eine neue Kategorie anlegen können, ohne den Entwurf der Vorlage zu verlieren.

Es geht nur um **Erstellen**. V08 baut noch keine Vorlagenliste, Detail-/Bearbeitungsseite, Statusaktionen oder automatische Verarbeitung beim Kontoaufruf. Der Einstieg bleibt verborgen, solange die spätere Liste fehlt. Die Produktfunktion bleibt standardmäßig gesperrt.

## Vorgehen nach einem späteren V08-GO

1. **Create-API:** Die bereits vorhandenen strikten Contracts und die D05-Modelle nutzen. Ein accountgebundener API-Service prüft Caller, Konto, Kategorie und bei privater Zahlungsquelle das Mitglied im Schreib-Snapshot. Er legt Root und Revision 1 an. Aktueller Monat und Fälligkeit kommen serverseitig aus dem P04-Kontokalender; eine fällige Vorlage braucht `create` oder `skip`. Vergangene Monate erzeugen keinen Backfill.
2. **Atomare Fachaktion:** Root, Revision, gewählte aktuelle Create-/Skip-Aktion und die passenden Activity-Events werden als ein konsistenter Write behandelt. Dazu D07s pro-Root-Transaktions- und Eventwriter-Regeln wiederverwenden oder gezielt in eine gemeinsam verwendbare Transaktionsroutine überführen. Eine ungültige Referenz, fehlende aktuelle Entscheidung, Berechtigungsentzug oder Fehler darf keine Teilanlage hinterlassen. Wiederholung derselben `commandId` darf keine zweite Vorlage oder Events erzeugen.
3. **Erstellungsseite:** Eine eigene Account-Route mit breitem Seitenformular, Desktop-Zweispaltenraster und mobiler Einspaltendarstellung. Felder: Titel, Art, erwarteter Betrag in Cent, Pflichtkategorie, optionaler Vorlagennotiztext, gemeinsamer/privater Zahlungsweg, bei privat Zahler, Startmonat, Intervall 1–600 Monate und optionaler Tag 1–31. Vier Vorschautermine bleiben rein berechnet. Eine aktuelle Create-/Skip-Entscheidung erscheint ausschließlich, wenn die neue Vorlage im aktuellen Kontomonat fällig ist. Kein Aktivschalter und keine Löschaktion im Formular.
4. **Kategorie-Schnellanlage:** Plus-Schaltfläche direkt am Selektor öffnet den fokussierten Kategorie-Unterdialog mit bestehendem Standard-/Custom-Split-Verhalten. Kategorieanlage nutzt den bestehenden Account-Endpunkt und Rechtecheck. Nach Erfolg wird die neue Kategorie gewählt; alle übrigen Vorlageneingaben bleiben erhalten. Abbrechen/Fehler des Dialogs verliert den Formularentwurf nicht.
5. **Abnahme und Übergabe:** Erst Produkt-/Contract-/Fixture-Wirkungskette vollständig abgleichen, gezielte API-/UI-Regressionen ausführen und unabhängigen Review einholen. Danach vollständiges `quality:full` samt echtem isoliertem Real-API-Browserlauf. Vorlagenfeature bleibt für normale Produktaufrufe deaktiviert. A- und Q-Status getrennt belegen und nach V08 STOP.

## Voraussichtliche Dateien

Die Liste benennt die erwarteten Änderungspunkte; beim späteren GO wird sie gegen das dann aktuelle Muster geprüft. Unnötige Änderungen an Contracts oder Kategorie-CRUD sind nicht eingeplant.

| Datei | Erwartete Änderung und Grund |
| --- | --- |
| `apps/api/src/services/recurrence-create.ts` | Neuer transaktionaler Create-Service: Referenz-/Autorisierungsprüfung, Root + Revision 1, aktuelle Entscheidung, idempotenter Command und Events. |
| `apps/api/src/models/recurrence-fields.ts` | Enger Mongoose-Retry-Fix für das eingebettete, unveränderliche Config-Snapshot-Schema: kein eigenes `__v`-Feld, damit Transaktionsrollback beim parallelen Idempotenz-Retry nicht an StrictMode scheitert. |
| `apps/api/src/services/recurrence-ensure.ts` | D07-Transaktionsroutine gezielt teilen/erweitern, falls Create den erzeugten Current-Slot atomar mit Root/Revision speichern muss. Keine Änderung des Ensure-Verhaltens außerhalb dieses Bedarfs. |
| `apps/api/src/routes/recurrence-mvp.ts` | Neue API-Route für den bereits spezifizierten `POST`-Create-Contract; von der vorhandenen Availability-Sperre geschützt. Legacy-Route und Legacy-DTOs bleiben unberührt. |
| `apps/api/src/server.ts` | Create-Route im Produkt hinter der Availability-Sperre mounten; nur in `NODE_ENV=test` und mit explizitem `TOBU_TEST_ENABLE_V08=1` vor dieser Sperre für isolierte Tests erreichbar machen. |
| `apps/api/src/services/recurrence-activity-scope.ts` | Enge Scope-Ausnahme für ein gemeinsames `recurrence.created`- plus erstes Occurrence-Event; beide Referenzzustände vor/nach der Transaktion weiter prüfen. |
| `apps/api/tests/fixtures/activity-stack.mjs` | V08-Opt-in nur an ausdrücklich dafür konfigurierte Create-Proben weiterreichen; Standard- und P03-Fixtures bleiben gesperrt. |
| `apps/api/tests/integration/recurrence-create.test.mjs` | Isolierte Mongo-ReplicaSet-/HTTP-Proben für shared/private Create, Rechte und Referenzen, aktuelle Wahl, Idempotenz, Events, Fehler und fehlende Teilwrites. Bestehendes `activityStack` wiederverwenden. |
| `apps/web/src/app/accounts/accounts.routes.ts` | Eigenständige Create-Route im Accountkontext einhängen; kein Listeneintrag und keine neue Hauptnavigation. |
| `apps/web/src/app/accounts/recurrences/recurrence-create.component.ts` | Formularmodell, Signal-Form-Validierung, Draftschutz, serverseitige Vorschau-/Aktionszustände und Speichern. |
| `apps/web/src/app/accounts/recurrences/recurrence-create.component.html` | Karten, Felder, vier Vorschautermine, nur bedingte aktuelle Entscheidung und klare Save-/Cancel-Fehlerzustände. |
| `apps/web/src/app/accounts/recurrences/recurrence-create.component.scss` | Breite, Desktop-Zweispaltenlayout und mobile Einspaltendarstellung nach UI-Spezifikation. |
| `apps/web/src/app/accounts/recurrences/recurrence-create.state.ts` | Accountbezogener NGXS-Zustand für Laden/Speichern/Kategorie- und Fehlerzustand, falls nicht sinnvoll in bestehende lokale Patterns integrierbar. Keine globale State-Registrierungsrefaktorierung. |
| `apps/web/src/app/accounts/recurrences/recurrence-create-data.service.ts` | Same-origin `/api`-Aufrufe mit gemeinsamen Contract-Typen für Kategorieauswahl, Vorschau und Create. |
| `apps/web/src/app/accounts/recurrences/recurrence-category-create-dialog.component.ts` | Kleine Schnellanlage mit bestehendem Kategorie-/Custom-Split-Vertrag und Übergabe der neuen Kategorie an das Formular. |
| `apps/web/src/app/accounts/recurrences/recurrence-create.component.spec.ts` | Formular- und Darstellungstests einschließlich Pflicht-/bedingter Felder, Draftschutz, Mobile-Reflow und Savezustände. |
| `apps/web/src/app/accounts/recurrences/recurrence-create.state.spec.ts` | Zustands-/API-Tests für Erfolg, Fehler und Accountbezug, falls die getrennte NGXS-State-Datei benötigt wird. |
| `apps/web/tests/e2e/recurrence-create.real.spec.ts` | Echter Browser + isolierte API: Shared/Private Create, Kategorie-Schnellanlage, Create/Skip, Reload/readback und Desktop/Mobile. |

Die bestehenden Contracts in `packages/contracts/src/recurrence-mvp.ts` enthalten bereits `RecurrenceCreateSchema`, `RecurrenceMutationResultSchema` und den POST-Operationsvertrag. Sie sollen unverändert genutzt werden. Nur falls der Impact-Check eine konkrete Lücke nachweist, kommen die Contracttests und generierte OpenAPI als begründete Zusatzänderung hinzu.

## Prüfungen und Abnahmepunkte

- API: echter JWT-Caller; Owner und berechtigtes registriertes Mitglied; fremdes Konto, unpassende/fehlende Kategorie, fehlender privater Zahler und widerrufene Berechtigung ohne Writes; unregistrierte Accountmitglieder funktionieren als private Zahler.
- Fachlogik: Vergangenheit erlaubt, aber ohne alte Buchungen; Server-/Kontomonat statt Client-Monat; nur eine Vorlage und Revision 1; aktueller Create-/Skip-Zweig nur bei Fälligkeit; keine Aktivstatuswahl; Notiz bleibt auf der Vorlage und wird nicht in `Transaction.notes` kopiert.
- Events: exakt ein `recurrence.created` mit echtem JWT-UserActor; nur bei gewähltem aktuellen Create/Skip zusätzlich das dazugehörige Ereignis. Fehler, Ablehnung, Abbruch, Retry und No-op ohne doppelte Events oder Teilwrites.
- Browser: tatsächlich speichern und nach Reload lesen; Desktop und mobile Breite, Tastatur/Accessible Name des Kategorie-Plus, Unterdialog schließen/abbrechen und Formdraft bewahren; Kategorieerstellung und neue Auswahl sichtbar prüfen.
- Danach erforderliche Contract-, Format-, Lint-, Typ-, Unit-, Integration-, E2E- und vollständige Qualitätsprüfungen gemäß `AGENTS.md` und Plan01. Die Integration im bewährten seriellen Modus `TOBU_INTEGRATION_CONCURRENCY=1`; keine Assertions lockern und keine Pflichtgruppe auslassen.
- Unabhängiger Schlussreview auf dem endgültigen Diff und den tatsächlichen Prüfbelegen. Fehlgeschlagene teure Schleifen gemäß P02-Retrospektive dokumentieren und vor der nächsten kostspieligen Runde mit dem Nutzer abstimmen.

## Grenzen und offene Designpunkte vor der Umsetzung

### Laufzeitbefund nach dem GO

Am 20.11.2026 schlug nur der parallele Create-/Retry-Fall mit `StrictModeError: Field __v is not in schema` beim Mongoose-`_resetSessionDocuments` fehl. Ursache ist das `versionKey` des strikten eingebetteten `configSchema` beim Retry-Rollback. Der Fix bleibt auf dieses Schema begrenzt; danach wird die einzelne Parallelprobe wiederholt, bevor die drei V08-API-Fälle erneut zusammen ausgeführt werden.

- `recurrenceFeatures` bleibt fest `false`. Die echte Create-Route wird im normalen Ablauf weiterhin von der Availability-Sperre mit404 beantwortet. Nur ein isolierter Testprozess mit `NODE_ENV=test` und `TOBU_TEST_ENABLE_V08=1` darf genau diese Route vor der Sperre erreichen; keine Produktkonfiguration kann das aktivieren. P03-Standardtests müssen weiter404 belegen.
- Erster Current-Slot und `recurrence.created` teilen einen `commitActivity`-Write. Die Activity-Scope-Prüfung erhält dafür den ganzen Intent-Satz, sodass sie die neue Root/Revision-Kombination vor und nach dem Commit korrekt prüft. Keine zweite fachliche Implementierung des D07-Ensure.
- Kategorie-Schnellanlage soll nach Möglichkeit vorhandene Kategorie- und Split-Logik wiederverwenden. Der bestehende Kategorie-Editor ist ein Drawer; die Spezifikation verlangt hier einen fokussierten Unterdialog. Wiederverwendung der Fach-/API-Logik ist gewünscht, nicht eine ungeprüfte Übernahme des falschen Layouts.

## Quellen und Ausgangsstand

- Externer Originalplan: `C:/Users/hoffm/Documents/DevProjects/tobu-finance-agent-docs/01_Buchungsvorlagen_Implementierungsplan.md`, Abschnitt **V08** und Abschnitt **61** (Einzel-GO/STOP); fachliche Aufgabe V08 und A-/Q-Gate insbesondere §V08/§25.V08.
- UI: `05_Buchungsvorlagen_UI_Spezifikation.md`, §§0A, 0C, 0E.1 und 2; Use Case: `04_Buchungsvorlagen_UseCases.md`, UC-R01 samt Reviewnachträgen.
- Repository: `docs/agents/runs/P03.md` (P03-Verträge und zukünftige IT-01–06-Zuordnung), `docs/architecture/recurrence-contract.md` (P04-/D07- und atomare Eventverträge), `docs/agents/runs/D07.md` (aktuelle D07-Abnahme), `AGENTS.md` und `docs/agents/runs/P02-retrospektive.md`.
- Start der Planung: Branch `feature/recurrences_2`, HEAD `2577ee2304df27c741e58ef696fc436ed6c7227a`. D07 wurde in Commit `2577ee2` abgelegt; die letzte vollständige automatisierte Gateprüfung war auf dem Dirty-Stand mit Produktcode vor diesem Commit und bestand 17/17. Nach dem Commit wurden keine Produktquellen oder Tests verändert. Die dokumentierten Vorgängerstände weisen P02/P03 und D04/D05 als PASS aus; D06 ist gemäß Nutzerentscheidung N/A; D07 ist A/Q PASS. Vor einem späteren Implementierungs-GO sind die jeweiligen Run-Belege gegen den dann aktuellen Stand zu prüfen.
- Vor diesem Plan lagen sieben uncommittierte P02/P04-Evidence-PNGs vor; sie sind nicht Teil von V08 und bleiben erhalten. Für die Commitübergabe wurde außerdem der Nachcommit-Vermerk in `D07.md` ergänzt. V08-Plan und dieser Vermerk sind daher aktuelle uncommittierte Dokumentationsänderungen, keine Produktimplementierung.

**STOP nach diesem Plan.** Es wurde keine V08-Implementierung begonnen und kein V08-PASS behauptet. Nächster zulässiger Schritt: ausdrückliches V08-GO.

## Gebündelte Korrektur nach unabhängigem Schlussreview – 20.11.2026

Der unabhängige Read-only-Review fand nach dem automatisierten Q-PASS einen High-Befund zum wiederverwendeten Account-Route-Component sowie zwei Medium-Befunde zur Monatsfälligkeit und zu noch fehlenden V08-spezifischen Nachweisen. Der Nutzer hat die Findings ausdrücklich zur Behebung freigegeben. Dieser Plan bleibt derselbe V08-Scope; es wird keine Folgephase begonnen.

| Datei | Gebündelte Änderung und Grund |
|---|---|
| `apps/web/src/app/accounts/recurrences/recurrence-create.component.ts` | Account-ID aus reaktiven Parent-Route-Parametern führen; Kontoansicht, Formularzustand und laufende Ladevorgänge beim Wechsel sauber erneuern. Vor Speichern den aktuellen Kontomonat auffrischen und die gemeinsame Fälligkeitsfunktion verwenden; serverseitige Choice-required-Antwort als autoritativ anzeigen. Verhindert Cross-account-Formularreste und veraltete Monatsentscheidung. |
| `packages/contracts/src/recurrence-mvp.ts` | Eine reine, gemeinsame `isRecurrenceDue`-Funktion zum vorhandenen MonthKey-/Intervallvertrag ergänzen, damit Browser und API nicht getrennt dieselbe Fachentscheidung implementieren. Keine neue Abhängigkeit und keine Schemaänderung. |
| `packages/contracts/tests/recurrence-mvp.test.mjs` | Unit-Nachweise für gleiche/vorherige/spätere Monate und Intervalle ergänzen, einschließlich Eingabegrenzen. |
| `apps/api/src/services/recurrence-schedule.ts` | `isDue` auf die gemeinsame Vertragsfunktion delegieren; `listUpcoming` und bestehendes API-Verhalten unverändert lassen. |
| `apps/api/src/routes/recurrence-mvp.ts` | Enger test-only-Race-Hook, der nach initialer HTTP-Accountauthentifizierung und vor dem V08-Service eine Membership widerrufen kann; nur im ausdrücklich opt-in isolierten Testprozess. Damit ist der erneute Autoritätscheck im Schreibsnapshot direkt belegbar. |
| `apps/web/tests/e2e/recurrence-create.real.spec.ts` | Realbrowserregression für Angular-Route-Wiederverwendung beim Kontowechsel, keine alten Kategorien/Zahler, aktuelle Konto-ID beim Speichern; kontrollierte veränderte Monatsantwort beim offenen Formular und erneute serverseitige Fälligkeitserkennung. |
| `apps/api/tests/integration/recurrence-create.test.mjs` | Echte JWT-/ReplicaSet-Fälle für registrierten Member-Caller, erfolgreiche private Current-Transaction mit korrekter Zahlerzuordnung und Membership-Entzug am Schreibsnapshot samt unverändertem Vollsnapshot. Die bestehende Member-/Kontomitgliedschaft wird direkt in der isolierten Test-DB als Fixture angelegt, weil die produktive Owner-API fremdverknüpfte Identitäten absichtlich nicht zuweist. |
| `docs/agents/runs/V08.md` und `docs/agents/runs/V08-evidence/*` | Reviewbefunde, Fix-/Prüfstatus, A/Q-Neubewertung und neue Quellhashes nachweisen. Historischen Gate- und Reviewstand erhalten. |

Vorgehen: zuerst Account-/Fälligkeitsverhalten und Regressionen gebündelt umsetzen; dann gezielte API-/Browserfälle plus betroffene Contracts/Typen/Format/Lint prüfen. Vor `node scripts/test-stack.mjs integration|browser <datei>` nach jeder API-Quelländerung `npm run build:api` ausführen: der gezielte Stackstarter startet `apps/api/dist` und baut die API nicht selbst; Root-Typecheck ist `--noEmit`. Den aktuellen Diff erneut unabhängig reviewen lassen. Erst wenn Findings geschlossen sind, das vollständige `quality:full` genau einmal neu ausführen und Report/Dirty-Quellstand abgleichen. Kein Commit, Push, Merge, Reset, Stash oder Deployment. Falls neue Fehler zu weiteren erwartbaren Schleifen führen, erneut den Prozesskontrollpunkt anwenden.

## Ergänzung nach aktualisiertem unabhängigen Review

Der Review am 20.11.2026 fand einen Race im `finally` des Formular-Saves: Wenn ein Request für Konto A nach dem Wechsel zu Konto B endet, darf er den `saving`-Status eines inzwischen laufenden B-Saves nicht zurücksetzen. Der gebündelte Fix erfasst die aktuelle Ladegeneration zu Beginn jedes Saves und erlaubt Status-/Fehleränderungen nach asynchronen Grenzen nur noch für dieselbe Generation. Die vorhandene Realbrowser-Kontowechselprobe hält den A-Request und anschließend den B-Request kontrolliert an, lässt A zuerst enden und belegt, dass der B-Submit bis zum Ende seines eigenen Requests gesperrt bleibt.

Der Folgereview fand dieselbe veraltete Statusmutation im Kategorie-Unterdialog (`categorySaving`/`categoryError`) und einen ungesicherten `error`-Schreibzugriff nach verschachteltem Refresh in `save()`. Dieselbe Generation- und Konto-Prüfung wird auf diese beiden Abschlusswege sowie `refreshMaster()` ausgedehnt. Eine isolierte Realbrowserprobe hält Kategorieanlage in Konto A und danach Konto B an, lässt A zuerst enden und prüft, dass B bis zum eigenen Abschluss gesperrt bleibt und nur die richtige Kategorie übernommen wird. Danach gezielter Browserlauf, unabhängiger Read-only-Review und genau ein aktueller `quality:full`-Lauf.
