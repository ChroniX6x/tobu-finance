# P04 – vollständiger Wirkungsabgleich vor der Korrekturbündelung

17.11.2026, Nutzerentscheidung nach Prozesskontrollpunkt: erst genau abgleichen, dann gebündelt korrigieren. Ausgang0839167 plus erhaltener P04-Diff; seit dieser Entscheidung keine Tests gestartet. Lesender unabhängiger Audit durch `/root/p02_final_review` ergänzt den eigenen Fluss-/CURRENT-/UI-Audit. Diese Liste ist keine Testabnahme.

## Bestätigte Änderungen und zusammengehörige Korrekturen

| ID | Vertrag → Consumer / Fixture | Notwendige gebündelte Korrektur |
| --- | --- | --- |
| A01 | `AccountResponse.calendar` → GET/List/Expanded/Create/PATCH/Members | Alle erfolgreichen Accountantworten müssen den serverseitigen Kalender projizieren; vorhandene Rückgabezweige sind bereits angeschlossen. Vollständige Account-/Expanded-Beispiele und Typnegativproben ergänzen. |
| A02 | `AccountMasterVm.calendar` → Stammdaten/Settings | API projiziert bereits. `master-data-access.spec.ts` hat zwei eigenständige Fixturefamilien (Zeilen26/142), beide ergänzen; vorhandenes Unit-Fixture ist schon ergänzt. |
| A03 | `AccountPlanningResponse.calendar` → Planning und drei Editoren | API und UI verwenden den geladenen Kontokalender. `calendar-flows.spec.ts` und `calendar-month-navigation.spec.ts` benötigen den Pflichtkalender unabhängig vom gewählten Referenzmonat. Kein optionales Schema als Ausweg. |
| A04 | neuer initialer GET ohne month → Browsermocks | Planning-/MonthView-Mocks müssen die exakte Route auch ohne Query abfangen. Festen Server-/Kontomonat liefern; erste Monatsauslassung und spätere explizite Monatskeys getrennt assertieren. Kein leerer Monat, kein Catch-all-Erfolg. |
| A05 | Wizardstartzone → gemeinsame `mockAccount`-/Create-Antwort | `helpers/mocks.ts` liefert gültigen Accountkalender. Wizardantwort aus tatsächlich gewählter Startzone und explizitem Testinstant, nicht aus Browserzone oder stets Berlin. Gezielte Tests übergeben den kontrollierten Instant. |
| A06 | serverseitiger Wizard-CURRENT → Sessioncheckpoint | Bereits vor den ersten Finanzwrites serverseitigen Monat festhalten; ältere gespeicherte initialMonth-Werte nicht überschreiben. Reiner Account-ID-Checkpoint muss den autorisierten Kalender nachladen. Startzone beim Zurücknavigieren aus vorhandenem Wizardstate wiederherstellen. |
| A07 | neue UI-Speicheraktion → Proof/Retry | Aktuell vergibt jeder Klick eine neue Intention. Unbekanntes Ergebnis0/5xx erfordert dieselbe Body-/Versions-/UUID-Wiederholung, damit der vorhandene Interceptor denselben signierten Beleg wiederfindet. Währenddessen keine neue Auswahl als blinder Retry. |
| A08 | ReloadMasterData → child wird zerstört | Lokale Auswahl/Status/Intention gehen sonst beim Reload verloren. Ein kleiner benutzer- und kontogebundener Session-Draft muss sie über Reload/Neuerstellung erhalten. Er ist UI-Zustand, kein neuer Domain-Receiptstore; keine Tokens speichern. Account-/Rollenwechsel und späte Antworten isolieren. |
| A09 | expliziter Deep-Link-Monat → MonthView/Planning | Initialisierung darf einen ausdrücklich gesetzten Querymonat nicht mit CURRENT überschreiben. Querymonat hat Vorrang; ohne Monat bestimmt der Server CURRENT. Accountwechsel lädt frisch; Retry erhält die beabsichtigte Monatsauswahl. |
| A10 | Legacy-POST ohne activeFrom → Kontozone/Version | Noch UTC. Default innerhalb derselben bestehenden Mongo-Transaktion aus gelesenem Konto und festem Serverinstant bestimmen; bestehender Writer schafft den gemeinsamen Account-Schreibkonflikt. Explizites activeFrom und vorhandene Daten bleiben unverändert. |
| A11 | neue Monatssemantik → `p02.test.mjs`, `month-intervals.test.mjs` | Defaultfälle an UTC-Grenzen auf tatsächliche Kontozone beziehen. Bei Berlin werden aus UTC-Februar/März- und Dezember/Januar-Grenzen gegebenenfalls März/Januar; CAL23 ist kontoabhängig. Historische Snapshot-/BankDate-/explizite Monatsfälle unverändert. |
| A12 | Activitycode45 → Shared Write/View/Decoder | `account.timezone.changed` muss wie der neue Mongo-Validator ausschließlich User/UserAction erlauben. Vorhandene allgemeine Systemerlaubnis für andere Codes erhalten. Positive User-, negative System-/Params-/Paar-/Subjectproben ergänzen. |
| A13 | aktueller Activitykatalog45 → historische Testkataloge | E03=`event-persistence.test.mjs` bleibt31, E05=`member-activity-migration.test.mjs` bleibt32, E07=`recurrence-activity-migration.test.mjs` bleibt44. Aktuelle neue Codes explizit aus diesen Präfixen ausschließen; neue45er Beispiele separat. `baseline.test.mjs` erwartet für eingefrorenes E07 weiterhin44. |
| A14 | sechste Migration → aktuelle Installation/Artefakt | `database.test.mjs` führt den neuen sechsten Schritt vor Ready-/Emptyplanprüfung wirklich aus; `scripts/test-artifact.mjs` prüft zusätzlich die neue ausgelieferte Datei. Historische Präfixkataloge und alte Migrationen bleiben unverändert. |
| A15 | Kontoversion0/null/fehlend → claim + Writer | Nullnormalisierung ist bereits per CAS/$set korrigiert. Shared Read muss jede tatsächlich sicher gespeicherte Version darstellen können; Mutation benötigt genügend Spielraum für die zwei vorhandenen Revisionsschritte. Grenzfälle vor Mutation kontrolliert abweisen, nicht erst in Antwortprojektion scheitern. |
| A16 | strukturell mögliche ungültige Datum-/Zonenwerte → sichere409 | Typisierter Policyfehler ist angeschlossen. Ungültige JS-Date-Repräsentation darf nicht vor der Fehlerabbildung mit toISOString abstürzen. Ungültige IANA-/Paarzustände bleiben fail-closed; keine Normalisierung unbekannter Nutzdaten. |
| A17 | neue POST-Aktion → MutationProof/Interceptor/Testhelper | Shared-Erkennung ist angeschlossen. Bestehende HTTP-Fixture verwendet428-Beleg korrekt. Ergänzende Pfad-/Body-/stabileRetry-Consumerproben fehlen; kein neuer Belegmechanismus. |
| A18 | neue Account-/Eventvalidatoren → vollständige Migration | Vorgänger/Indexzustand eingefroren. Neue Eventvariante, separate Subjectbindung und User-/Pairguard wurden unabhängig statisch verglichen. Neue Up/Down/Partial-/Tools-Restore-/Recoveryfälle bleiben auszuführen; nie reale Nutzdaten verwenden. |
| A19 | tatsächliche Schemas/Routen → OpenAPI/Dokumentation | Bestehenden Generator nach der gebündelten Änderung ausführen; neue Route bleibt Accountaktion, Recurrence-/Auto-Ensure bleibt AUS. Aktuelle Dokumentation von historischen P03-Komponenten unterscheiden. |
| A20 | neue Oberfläche/Transactions → Abnahme | Neue Component-/State-/Mock-/Realbrowserproben, echter Save/Render, Rolle/Konto/Netzfehler/Mobile/Tastatur/Bilder. Echte P04-Mongo-Schreibkonflikt-Fixture, Rollback, LostReply, Restart und Versionsraces; D07-Parent-/Occurrence-Races ausdrücklich später. |
| A21 | IANA-Monatsanfang als Fold/Gap | Ein doppelt vorkommender lokaler Monatsanfang muss den frühesten gültigen Instant wählen, unabhängig vom aktuellen Luxon-Offset. `getPossibleOffsets()` und Goldenfall Havanna1.Nov2026=04Z ergänzen; Gap behält ersten gültigen Tagesbeginn. |
| A22 | neue erforderliche BSON-Zonenfelder → rohe ACL-Fixtures | `account-access.test.mjs` und `actor-context.test.mjs` legen rohe ownerlose Accounts auf aktuellem Schema an: Berliner Defaultfelder ergänzen, ungeklärte User-/Ownerverknüpfung unverändert. `domain-revisions-migration.test.mjs` dagegen läuft vor P04 auf historischem Präfix und bleibt unverändert. Der Seed erzeugt Accountdokumente bereits über das aktuelle Mongoose-Modell samt Defaults; weder Referenzmonat noch Seed-/Upgradesemantik ändern. Multiline-Suche aller direkten Account-Inserts bestätigt diese drei Stellen. |

Die frühe Reviewvermutung eines fehlenden `commandId` im P03-Beispiel wurde anhand von `...mutation` verworfen: UUID ist vorhanden. Dort keine unnötige Reparatur. Die Runtime-Browserresponseprüfung bleibt strikt.

## CURRENT-Audit: ausdrücklich unverändert oder bereits richtig angeschlossen

| Bereich | Entscheidung und Grund |
| --- | --- |
| API Planning/MonthView | Ohne expliziten Monat Konto-/Clock-CURRENT; explizite MonthKeys bleiben erhalten. Planning liefert zusätzlich Kontokalender für Rückwirkungsprüfung. |
| API Overview | Aktuelle Einkommens-/Expense-/Pending-/Insightsfilter und Historienfenster beziehen sich auf Kontomonat. `account.currentMonth` als Datum des letzten verlässlichen Saldos ist absichtlich ein anderer Begriff und wird nicht umbenannt/umgeschrieben. |
| API Summary | Zonenfelder müssen in der Kontoquery enthalten sein (bereits ergänzt). Je Konto eigenes Historienfenster; bereits gelesene accountgescopte Salden werden wiederverwendet. Verlässlicher Saldomonat bleibt tatsächlicher Snapshot, nur fehlender Snapshot nutzt CURRENT-Fallback. |
| Insights | Verwendet den mitgegebenen `currentMonthISO`; erfindet keinen eigenen Clock-/Zonenkontext. Caller Overview liefert den richtigen Wert. |
| ContributionRule-Generator | Verwendet explizite Budget-/Monatsintervalle und Parent-/Categorydaten, keinen selbst berechneten CURRENT. Nicht als neue Zonenengine umbauen. |
| AccountShell/NGXS/Deep-Links | Shell lädt Overview für die tatsächliche Account-ID. UI MonthView/Planning dürfen keine Browser-CURRENT-Vorgabe schicken; explizite Querymonate sind A09. Vorlagen-/Activity-Links nicht pauschal umschreiben. |
| BankDate-/Zahlungseditoren | „Heute“ als auswählbarer Kalendertag und tatsächliche BankDate bleiben Tagsemantik. Keine Umdeutung anhand Kontozone, keine Änderung gespeicherter Finanzmonate. |
| `shared/utils/calendar-picker.ts` | Explizite UTC-Hilfsfunktion bleibt als bestehende Utility/Unitprobe erhalten; produktive Account-CURRENT-Caller werden entfernt. Kein neuer kanonischer Kalender. |
| `utils/reliableBalance.ts` | Im aktiven API-Routing nicht importiert; bereits vorhandener ungenutzter Helper, kein P04-Refactoring. Aktive Summary/Overview-Pfade sind separat geprüft. |
| Legacy Calculation-Ansicht | Lädt ausschließlich `/test/calc-data-*` bzw statische Demo-Datei, hat keine Account-ID und keine Konto-Finanzwrites. Kein fachlicher Konto-CURRENT; bestehende unabhängige Demo nicht als P04-Kontoanbindung ausgeben. |
| Auth-/Activity-/Operationszeitstempel | Echte UTC-Instants, keine Geschäftmonate. Bestehenden zentralen Writer/Clock-/Authbetrieb erhalten. |
| Seeds/Baseline/historische Migrationen | Administrativer fester Referenzmonat und immutable Snapshots; keine Konto-CURRENT-Aktualisierung alter Daten oder Snapshot-Neugenerierung. |

## Ablauf der Korrekturbündelung

### Nachtrag zur Vorbereitung

Die neue Migrations-/Race-/Browsernachweise wurden unabhängig statisch geprüft; zweite Owneridentität, Reloadsynchronisation und Angular-Konsolenlistener danach korrigiert. Vertrags-TypeScript und48 Contracttests bestanden; Contractstruktur bestand auf genehmigtem Host. Workspace-Provenienz war in dieser Matrix unvollständig erfasst: nach Middleware meldete der nächste Lauf Accountmodell. Vollständiger nachgeholter lesender Abgleich aller110 Importmanifestdateien bestätigt ausschließlich `src/models/Account.ts` als verbleibenden nicht begründeten Adaptionspfad. Manifest/Hashes unverändert lassen. Keine weitere Korrektur oder Testausführung bis zur im Run dokumentierten Prozessentscheidung. Kein P04-A/Q-PASS.

1. Diese Liste und alle konkret betroffenen Pfade vor der Änderung in den Plan übernehmen; unabhängige Findings mit späteren bereits erfolgten Korrekturen abgleichen.
2. Bestehende Implementierung und sämtliche betroffenen aktuellen Fixtures in einem zusammenhängenden Paket korrigieren. Historische Grenzen bewusst erhalten. Neue verpflichtende Feature-/Fehlerproben ergänzen.
3. Änderungen statisch gegen diese Matrix gegenlesen, Generator/Manifest/Format konsistent aktualisieren. Erst danach kleine aussagekräftige Contract-/Typ-/API-/Browserprüfungen. Keine Vollsuite als Fehlersuche.
4. Erforderliche DB-/UI-/Race-/Restorebelege, unabhängiger Vorabreview und die vollständige P04-Abnahme bleiben Pflicht. Kein bestehendes partielles PASS auf weitergeänderte Quellen übertragen.
