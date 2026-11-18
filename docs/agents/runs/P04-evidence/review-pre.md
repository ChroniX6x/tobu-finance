# P04 – unabhängiger Vorabreview vor dem Vollgate

17.11.2026. Reviewer `/root/p02_final_review`, getrennt von der Implementierung. Nur Quellen, Diffs, vorhandene Nachweise und Bilder gelesen; keine Tests gestartet oder Produktdateien verändert. Ausschließlich dieser Bericht wurde geschrieben.

**18.11.2026: Vorabreview PASS, bereit für den autorisierten zweiten vollständigen Gate. P04 A=NOT-RUN, Q=FAIL bis zum neuen Abschlusslauf und Schlussreview.** Alle bestätigten Vorbereitungsfindings sind geschlossen; die früheren Fehlversuche unten bleiben historische Ergebnisse. Dies ist keine Gesamt- oder Schlussabnahme.

## Abschließende Bereitschaft nach Restgruppen und History-Nachlauf

Der Nutzer hat die Fortsetzung zum Abschluss nach dem Prozesskontrollpunkt ausdrücklich freigegeben. Die Baseline-Erwartung ist mit vollständigem API-Unitlauf42PASS belegt. Die acht zuvor nicht erreichten offiziellen Gruppen liefen seriell vollständig durch: alle Exit0 außer dem unten dokumentierten veralteten F2/CAL21-Historienfensterfall in Integration (ein Unterfall plus Parentfail,210/212PASS). Dessen konkrete Korrektur und der optionale sichere Dateifilter wurden unabhängig statisch geprüft.

Nun selbst gelesen: `history-lint-2.json` Exit0 (offizieller baselinebewusster Lint), `history-tooling.json` Exit0, `history-integration.log/.json` Exit0,16/16PASS ohne Skip/Cancel, gesamte Month-Intervals-Datei mit drei echten API-Prozessen und MongoDB, Ende18.11.2026 19:05:33.622Z. Der erste direkte Lintfehler bleibt dokumentiert und wurde nicht durch Baselineerweiterung oder Produktlockerung umgangen. Der gezielte Nachlauf schließt die bestätigte History-Assertionlücke; er ersetzt nicht den zweiten vollständigen Gate.

`source-history.json` bindet837 Dateien auf dirty0839167. Gegen `source-remaining-end.json` änderten sich ausschließlich `apps/api/tests/integration/month-intervals.test.mjs` und `scripts/test-stack.mjs`. Alle aktuellen837 Hashes wurden unabhängig erneut verglichen: keine Abweichung; keine weiteren Produktquellen geändert. Die erneut archivierten vier Regressionbilder und wiederhergestellten historischen P02-Bytes sind anhand aller Manifesthashes geprüft; P02-Evidenzdiff leer.

Keine offenen bestätigten Findings für den erneuten Vollgatestart. Der vorgeschriebene17-Gruppen-Gate muss nun den vollständigen unveränderten Integrationsstand belegen, danach unabhängiger Schlussreview mit Start-/Endhashen, offiziellen Ergebnissen und aktuellen Bildern. A/Q-Gesamtstatus bleibt bis dahin ausdrücklich unverändert; keine Folgephase oder Commitfreigabe.

## Wiederaufnahme18.11.2026 – Restgruppen und History-Fix

Die vorhandenen `remaining-*.json` wurden unabhängig gelesen: vollständiges API-Unit, Web-Unit, Mockbrowser, Replica, Realbrowser, Lifecycle, Paket und Artefakt jeweils Exit0; Integration Exit1. Kein fehlender oder roter Gruppenbeleg wird dadurch als Gesamt-PASS ausgegeben. `source-remaining-start.json` und `source-remaining-end.json` binden denselben837-Datei-Stand auf dirty0839167. Gegenüber diesem Stand sind aktuell ausschließlich `apps/api/tests/integration/month-intervals.test.mjs` und `scripts/test-stack.mjs` geändert, unabhängig anhand der Hashes bestätigt.

Statische Klassifikation des History-Fixes: Berliner Account-CURRENT ist beim UTC-Referenzprozess November, bei beiden Grenzinstants der Tokyo-/LA-Prozesse Dezember. Deshalb enthält das jeweils dreimonatige Summaryfenster für UTC drei gespeicherte Werte, für beide Grenzprozesse nur Oktober/November; der verlässliche Snapshot bleibt November mit99.999.999 Minor. Die Korrektur ergänzt ausdrücklich die Accountkalenderassertion und erhält BSON-Snapshots, Cent-/Integer- sowie November-Snapshotassertionen. Dies passt zur P04-Produktsemantik; keine Produktlockerung oder Baselineänderung.

Der optionale Integrationsdateifilter in `scripts/test-stack.mjs` akzeptiert ausschließlich einfache `.test.mjs`-Dateinamen und setzt den festen `tests/integration/`-Pfad davor. Ohne Argument bleibt die vollständige Gruppe unverändert. Browserfilter bleibt analog auf `.real.spec.ts` begrenzt; lokale Docker-/Testdatenbank-/Backup-/Cleanup-Isolation ist unverändert. Der neue gezielte `history`-Nachlauf muss Lint, Tooling und die gesamte Month-Intervals-Datei erfolgreich belegen. Bis dahin keine erneute Vollgatefreigabe. Keine Tests oder Produktänderungen durch den Reviewer.

18.11.2026, Nachkontrolle: verbleibende Gruppen sind abgeschlossen; API-Unit42PASS, Mock183PASS, Realbrowser33PASS sowie Web/Replica/Lifecycle/Paket/Artefakt Exit0. Integration210/212PASS enthält genau den veralteten F2/CAL21-Historienfensterfall plus seinen Parentfail. `source-remaining-start/end.json` haben identische837 Quellen. Gegen diese Bindung änderten sich nur Month-Intervals-Test und Teststackfilter, keine Produktquellen. Der erste `history`-Versuch stoppte bereits bei direktem ESLint: `history-lint.json` Exit1 wegen des schon in HEAD vorhandenen ungenutzten `root`-Imports in `scripts/test-stack.mjs:7`. Kein neuer Filterfehler; Tooling/Integration nicht erreicht. Offiziellen baselinebewussten Lintpfad verwenden, keine Baseline erweitern. Ergebnis weiter offen.

## Fehlgeschlagener erster Vollgate – unabhängige Klassifikation

`quality-full.log/.json` und offizielles `quality.json`: Lauf17.11.2026 21:50:54.772–21:53:01.641Z, Exit1. Acht Gruppen zuvor bestanden; `test:api`41/42PASS,1FAIL. `source-comparison.json`: gleicher HEAD, keine geänderten oder entfernten Quellen. Der Rohfehler ist unabhängig gelesen: aktuelle Mongoose-Accountprojektion enthält zusätzlich `effectiveZone`/`pendingZone` (`bsonType: ['string', 'null']`) und `effectiveAtUTC` (`bsonType: ['date', 'null']`), die erwartete aktuelle Modellprojektion enthält sie noch nicht.

Klassifikation: veraltete Assertion für das durch P04 absichtlich erweiterte aktuelle Modell; kein Anlass, historische Baseline oder angewandte Migrationen zu verändern. Korrektur im bestehenden unabhängigen Erwartungsaufbau ausschließlich für `accounts`: diese drei wörtlichen Eigenschaften ergänzen. Den vollständigen DeepEqual, übrige Collections/Indizes sowie eingefrorene E07=44-/E05=32-Validatorprüfungen erhalten. Erwartung nicht aus dem zu prüfenden Modell generieren und keine Felder aus dem Vergleich herausfiltern. Neue echte Mongo-Validatoren bleiben bewusst strenger als optionale Mongoose-Pfade; erfolgreiche unveränderte Tools-Migrationsproben werden dadurch nicht ungültig.

Keine weiteren Tests oder Produktänderungen durch den Reviewer. Der Nutzer hat die Fortsetzung nach dem Prozesskontrollpunkt ausdrücklich freigegeben. Vollgatebereitschaft bleibt bis zum Ergebnis der gebündelten Restgruppen erneut offen; vollständige Gate-/Schlussreviewpflicht unverändert.

### Statische Nachkontrolle der Baselinekorrektur und Restgruppen

Die einzige Quelländerung gegenüber dem gescheiterten Vollgate ist `apps/api/tests/unit/baseline.test.mjs`: drei unabhängig benannte BSON-Feldtypen im bestehenden vollständigen DeepEqual und aktualisierter Testtitel. Keine Vergleichsfilter, keine aus dem Produktmodell abgeleitete Erwartung, keine Änderung historischer Baseline oder32/44-Assertions. Korrektur statisch sachgerecht; kein neues bestätigtes Finding.

`source-remaining-start.json` bindet837 Dateien auf dirty0839167; unabhängig mit `source-end.json` verglichen: ausschließlich diese Unit-Testdatei verändert. Aktuelle837 Hashes stimmen ebenfalls. Der `remaining`-Runner ist gegen die offizielle Reihenfolge in `scripts/quality.mjs` abgeglichen: zuerst vollständiges `test:api`, danach die acht bisher nicht erreichten Gruppen `test:web`, `e2e`, `test:replica`, `test:integration`, `e2e:real`, `test:lifecycle`, `package:artifact`, `test:artifact`, seriell mit isolierter bestehender Infrastruktur. Fehler werden pro unabhängiger Gruppe gesammelt; bei fehlgeschlagener Paketierung wird deren abhängiger Artefakttest ausdrücklich nicht als geprüft behandelt. Diese Vorbereitung ersetzt den anschließenden vollständigen17-Gruppen-Abschlusslauf nicht. Ergebnisse laufen noch; keine erneute Gatefreigabe oder Gesamtwertung aus dem statischen Abgleich.

## Abschließender Cross-Zone-Nachtrag

Der nach dem ersten Bereitschaftsbericht entdeckte alte Queryglob in `calendar-cross-zone.spec.ts` ist korrigiert. Exakter GET-Pfad erfasst den initialen Request ohne Query; Account-GET und MonthView verwenden denselben ausdrücklich gewählten UTC-Kalender und Testinstant. Initiale Monatsauslassung wird getrennt von expliziter Navigation geprüft; bestehende BankDate-Assertions bleiben erhalten. Die unabhängige Suche bestätigt acht einschlägige Browserdateien und keine verbliebenen `month-view?**`-/`planning?**`-Globs. Andere Fundstellen sind explizite Finanzmonate oder Real-Smoke ohne Mocks.

`source-cross-zone.json` bindet837 Dateien auf unverändertem dirty0839167. Gegen `source-drawer.json` änderte sich ausschließlich `apps/web/tests/e2e/calendar-cross-zone.spec.ts`; sämtliche aktuellen837 Quellhashes wurden unabhängig erneut verglichen, ohne Abweichung. `cross-zone-lint.json` und `cross-zone-types.json` jeweils Exit0. `cross-zone-browser.log/.json`:8/8PASS, Exit0, Ende17.11.2026 21:48:55.960Z; sämtliche vom geänderten Helper abhängigen Zahlungsdrawer-/Navigationsfälle in vier Browserzonen. Andere unveränderte erfolgreiche Gruppen wurden dafür nicht wiederholt. Kein weiterer Produktcode geändert. Dieser Nachtrag ersetzt den vorläufig offenen Bereitschaftsstatus; er ersetzt keine Gesamtprüfung.

## Grundlage und tatsächlicher Stand

- Branch `feature/recurrences_2`, HEAD `083916700129f40ebf7662d694e2b21b280d0c26`, Dirty-Arbeitsbaum; keine Commitfreigabe. Bestehende Änderungen erhalten.
- Grundlage: `AGENTS.md`, Leitfaden, P02-Retrospektive, P04-Plan/Run und Wirkungsabgleich A01–A22; Original01 §§53–61, insbesondere57.2–57.6. Original01 SHA256 erneut gelesen: `f92fd310aad93b6c17520c3f149bedcb09e14a8cbc6fbb1f4cc520ca7e18c2ca`.
- P00/P02/P03 sowie H08/Event-Abnahmen sind historische Voraussetzungen, kein aktueller P04-PASS. Historische Baseline und fünf Vorgängermigrationen haben keinen Diff. Die neue Migration erweitert den eingefrorenen Eventvorgänger ausschließlich um neue Codevariante, Subject-Account-Bindung und User-/Paarbedingung; dieser Objektvergleich wurde unabhängig durchgeführt.
- `source-targets.json` bindet den ersten API-Lauf. Danach dokumentierte Korrekturen in Account-No-op, Racefixture und Kalenderbrowserproben. `source-corrections.json` und `source-corrections-end.json` enthalten identische837 Quellhashes. Danach änderten sich ausschließlich die zwei MasterData-Drawer-Testdateien. `source-drawer.json` bindet diesen Stand; alle837 Hashes wurden unabhängig mit den aktuellen Dateien verglichen: keine Abweichung. Dokumentation liegt außerhalb dieses Laufzeit-/Testquellinventars.
- Die neue Migration und ihre Tools-Probe blieben seit dem erfolgreichen Migrationsblock unverändert; dessen Wiederholung ist deshalb vor dem Vollgate nicht erforderlich.

## Geprüfte fachliche und technische Pflichten

| Pflicht | Ergebnis des lesenden Abgleichs / aktueller Nachweis |
| --- | --- |
| TZ-01/02/03/05/09: IANA, Berlinstandard, Konto-CURRENT, Owner-/Member-/Fremd-/Admin-/ownerlose Grenzen | Sharedverträge, Accountprojektionen, isolierte JWT-/HTTP-Hauptprobe, aktuelle ACL-BSON-Fixtures und Browserproben abgeglichen. Strikte Payloads, keine Actor-/Boundaryübernahme. |
| TZ-04/06/13: zukünftiger Termin, Pendingbasis, DST/Monats-/Jahres-/Schaltjahrgrenzen | Eine Policy mit festem Requestinstant, kanonischem Calendar und Luxon; frühester gültiger Fold-Monatsanfang, sichere Maximalgrenze, passive Aktivierung ohne Writes. Policyproben und echte Grenzprojektion vorhanden. |
| TZ-07: Finanz-/Parent-/Split-/BankDatebestand | Hauptprobe vergleicht vorhandene Finanzdaten vor/nach; Migration verwendet BSON-Erhaltung und tatsächliche Tools-Restores. Breite bestehende Finanz-/H08-Regression bleibt Pflicht im Vollgate. Noch nicht vorhandene Recurrence-Domain wird nicht als geprüft ausgegeben. |
| TZ-08/14: Account-CAS, Parallelowner, Consumer, Revokation | Echte lokale Mongo-Service-Fixture schreibt dasselbe Accountdokument, erzwingt beide Konfliktreihenfolgen, verwendet zwei Owneridentitäten und prüft fremden Zugriff/Revokation. Fehlende/null Revision normalisiert atomar auf0; Claim plus Writer berücksichtigen Revisionsspielraum und geben tatsächliche Endversion zurück. |
| TZ-10/11/12 und EIT-18/35: atomare Activity, Ersetzen/Aufheben/No-op | Zentraler Writer, SharedUserguard und WriterOwnerguard; genau eine Planung und ein Event bei Änderung. No-op verhandelt separaten signierten Beleg und schreibt nichts. Historische31/32/44-Testkataloge bleiben erhalten, aktueller Katalog45. |
| TZ-15 / relevante EIT-09–13/31/32 | Tatsächliche Socketantwort verloren, gleiche UUID/Version/Body/Proof nach API-Neustart; echter Commit-Failpoint und Rollback. Zusätzlich verlorene No-op-Antwort über Monatsgrenze: alter No-op-Beleg ergibt409 vor neuen Writes. |
| Shared Zod/TS/OpenAPI, Pflichtkalender, CURRENT-Consumer | Vollständige Account-/Expanded-/MasterData-/Planning-Beispiele und Typnegativproben; generierte tatsächliche Route. Planning/MonthView übernehmen explizite Querymonate, sonst Server-CURRENT. Overview/Summary erhalten separate verlässliche Snapshotmonate. Wizard hält Servermonat vor Finanzwrites fest. |
| Oberfläche / Recovery | Benutzer-/kontogebundener Draft vor HTTP, stabile Intention bei unbekanntem Ergebnis, Reload-/Kontowechsel-/Rollenisolation. Reale Startzonenauswahl und Save/Render, abweichende Browserzone,390px, Tastatur und Memberansicht. Keine neue Receiptdomain oder Proofengine. |
| Migration / Recovery | Vier erfolgreiche echte Unterproben: leer/alt und Up/Down; strikte neue Events und Downschutz; tatsächliche Tools-Wiederherstellung nach Up-/Down-DDL-Fehler; verifizierter Resume und mehrdeutiger Zustand mit Restore. Keine vorhandenen Finanzdatenbanken verwendet. |

## Gelesene aktuelle Prüfergebnisse

Alle nachstehenden Command-JSONs nennen HEAD0839167 und Dirty=true; Rohlogs bleiben maßgeblich.

| Beleg | Tatsächliches Ergebnis |
| --- | --- |
| `target-api.log/.json` | Gesamt rot wegen Racefixture500 statt404. Vier Migrationsunterproben und Haupt-API-Probe bestanden. Kein Gesamt-PASS für diesen Lauf. |
| `correction-api.log/.json` | Exit0,2PASS: Haupt-API und Raceprobe einschließlich korrigierter Fixturefehlerabbildung und No-op-Verlustfall. |
| `target-web-unit.log/.json` | Exit0,12PASS: neue Draft-/Componentproben und Proofinterceptor. |
| `target-browser-mock.log/.json` | Exit1:48PASS/1FAIL; falscher Drawer-Wrapper im bestehenden Rollentest. Fehler nicht als Produkt-PASS umgedeutet. |
| `target-browser-real.log/.json` | Exit0,14PASS: neue Zeitzonenprobe, Kalender-QA und Wizard/Snapshot in vier Browserzonen. |
| `drawer-mock.log/.json` | Exit0,3PASS, Ende21:31:49.660Z; korrigierter sichtbarer Drawer-Inhalt statt appendTo-Wrapper. |
| `drawer-real.log/.json` | Exit0,3PASS einschließlich Setup, Ende21:33:24.455Z; beide echten MasterData-Rollenproben. |
| Contract-/Vorbereitungsbelege |48 Contracttests und53 echte Routen zuvor grün, zugehörige Quellen unverändert. Aktuelle Workspace-/Format-/Policy-/API-Buildbelege grün; `correction-types`, `correction-build`, `correction-lint-2`, `drawer-format`, `drawer-lint` jeweils Exit0. Rote Vorgänger bleiben historische Fehlversuche. |

Die drei aktuellen P04-PNGs wurden vom Reviewer selbst geöffnet: Desktop zeigt gespeicherte Planung; mobiles Ownerbild zeigt nach bestätigter Aufhebung bedienbares Select/Speichern; mobiles Memberbild zeigt den Kalender ohne Schreibaktion. Zeitzoneninhalt ist lesbar. Übergreifende alte Shellgestaltung ist keine neue P04-Implementierung.

## Übergabe und Grenzen

Nachweisschutz vor Vollgatestart erledigt: vier vom Drawer-Realtest neu erzeugte P02-Regressionsbilder sind mit dem vorhandenen `archive-images`-Modus nach P04 archiviert; historische P02-Bytes wiederhergestellt. Reviewer prüfte alle acht Hashbindungen im Manifest und den leeren P02-Evidenzdiff selbst. Kein erneuter Test dafür erforderlich. Für das Vollgate Start-/Endhashbindung des unveränderten geprüften Quellstands sichern; dessen neue Regressionsbilder anschließend ebenso archivieren.

Das vollständige `quality:full` mit allen17 Pflichtgruppen ist noch nicht gelaufen. Keine Pflichtgruppe, reale API-/Docker-/Replica-/Browser-/Artefaktprüfung oder bestehende Finanzregression darf ausgelassen werden. Erst vollständiges Ergebnis plus unabhängiger Schlussreview erlauben die P04-A/Q-Bewertung; Abschlussdokumentation muss dann die inzwischen historischen NOT-RUN-Listen ausdrücklich ablösen.

D07-Ensure-/Parent-/Occurrence-Cross-Races bleiben später verpflichtend. Recurrence-/Auto-Ensure bleibt fest AUS. AUTH-/Betriebs-/Dependency-Security-Gesamtstatus, CI, vorhandene Nutzdatenmigration und Produktion sind hiermit nicht abgenommen. Kein Commit, Push, Merge, Deployment oder Übergang in eine Folgephase.
