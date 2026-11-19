# D05 – unabhängiger statischer Zwischenreview

19.11.2026, Reviewer `/root/p02_final_review`. Lesender Review von Plan/ADR, Modellen, Guardhelper, Migration, aktuellen Verbrauchern sowie Unit-/Integrationsfixtures. Keine Tests oder Infrastrukturproben gestartet, keine Produktdateien geändert; ausschließlich dieser Bericht geschrieben. **Keine D05-A/Q-Abnahme, kein Vorab-Gesamt-PASS.**

## Aktueller Nachreview der gebündelten Korrekturen

Der zusätzliche tatsächliche `pre('save')`-Guard schützt nun auch bei `validateBeforeSave:false`; neue Unitnegativprobe vorhanden. `database.test.mjs` plant und führt D05 ausdrücklich vor den bisherigen Ready-/No-pending-Assertions aus. Beide unten historisch beschriebenen Restpunkte sind statisch geschlossen. Noch keine unabhängige Bestätigung echter DB-Ausführung.

Die Initialisierungspositivprobe ersetzt kontrolliert und nur innerhalb `try/finally` die Collectionmethode, prüft den unveränderten `$exists:false`-Filter und die nach Queryhooks/Casting verbleibende Provenienz. Das ist ausdrücklich ein Unitbeleg des Mongoosepfads; der Stub beweist keinen Mongo-Write und wird nicht als solcher gewertet. Tatsächliche Initialisierung, Immutability/Save, Reassignment und DB-/Recoveryfälle müssen später real ausgeführt werden.

Der zuletzt bestätigte Testvertragsbefund ist ebenfalls geschlossen: Der Unitindexvergleich wandelt nun `key` in `Object.entries(key)` um, bevor die vollständigen sortierten Definitionen verglichen werden. Compoundindex-Keyreihenfolge ist damit tatsächlich Teil der Assertion; Indexdefinitionen und historische Erwartungen bleiben erhalten.

Abschließender kleiner Nachtrag19.11.2026: Die Save-Negativfixture unterscheidet nun die schon durch strikte Setter abgewiesene Ersetzung vom tatsächlichen Pre-Save-Pfad. Nach ausdrücklichem `markModified('provenance')` muss `save({validateBeforeSave:false})` den zusätzlichen Saveguard treffen. Dies ist ein gezielt konstruierter Unitnachweis des Hooks, kein tatsächlich gespeicherter Datenbankfall. `api-unit-current.log` unabhängig gelesen:55/55PASS,0Fail/Skip/Cancel; aktueller API-Build laut vorhandenem Buildnachweis erfolgreich. Keine weiteren bestätigten statischen Implementierungs-/Unitrestpunkte aus diesem Zwischenreview.

Docker-/DB-/Vollgate-Nachweise bleiben BLOCKED. Der Reviewer hat die laufenden Build-/Unit-/Lint-/Formatgruppen nicht gestartet; deren Ergebnisse ersetzen keine echten Migrations-/Constraint-/Restorebelege. Kein D05-Vorabgesamt- oder A/Q-PASS.

## Abgeglichene frühere Findings

Die früher bestätigten Query-/Immutable-Anschlüsse wurden gebündelt bearbeitet: Konfigurations- und Herkunftsblattpfade sind zusätzlich immutable; `protectImmutableFields` prüft dotted Pfade und ihre Container, `$rename`-Ziele, Queryreplacement/Pipelines und blockiert Replacement-/Bulkoperationen. Tests erwarten ausdrückliche Ablehnung statt stilles Ignorieren bei `strict:'throw'`; erlaubte Discard-/Zuordnungsänderung wird separat geschrieben und zurückgelesen. Provenienzinitialisierung ist auf expliziten Filter `provenance.$exists=false` ohne Upsert begrenzt. Aktuelle Finanzroute schreibt weiterhin nur gewöhnliche `$set`-/`$inc`-Felder; keine vorhandene produktive Transaction-Bulk-/Replacementverwendung gefunden.

## Zwei zuerst bestätigte Restpunkte – inzwischen statisch geschlossen

1. **Save-Schutz trotz ausgeschalteter Validierung.** `apps/api/src/models/recurrence-fields.ts:66` installiert den Dokumentguard nur als `pre('validate')`. Ein `save({ validateBeforeSave:false })` führt ihn nicht aus. Lokaler Mongoose-Primärquellcode `node_modules/mongoose/lib/plugins/validateBeforeSave.js` überspringt die Validierung bei dieser Option ausdrücklich. Insbesondere vollständiger Provenance-Containerersatz benötigt Schutz unabhängig von der Validierungsoption. Guard zusätzlich im tatsächlichen Savepfad durchsetzen und einen passenden Unit-/echten Integrationsnegativfall ergänzen; Änderung darf nicht gespeichert werden. Raw-Collectionwrites bleiben die ausdrücklich dokumentierte vertrauenswürdige Grenze, keine erfundene Mongo-Immutablegarantie.

2. **Aktuelles Installationsfixture endet noch vor D05.** `apps/api/tests/integration/database.test.mjs:94–98` führt nur bis zur P04-Zonenmigration aus und erwartet anschließend `schemaStatus.ready=true` sowie leeren Pendingkatalog. Mit neuem D05-Eintrag ist das falsch. Den siebten aktuellen Migrationsschritt ausdrücklich planen/ausführen, danach unveränderte Ready-/No-pending-Assertions. Datei vor Änderung in die Wirkungsliste aufnehmen. Historische Präfixkataloge und Baseline unverändert erhalten.

Diese Befunde sind statisch bestätigt, nicht als bereits reproduzierte Testfehler ausgegeben. Nach Korrektur erneut gegenlesen; noch keine zusätzliche Testschleife durch den Reviewer.

## Migration und Grenze der Datenconstraints

Keine weitere bestätigte Abweichung im gelesenen Migrationsanschluss: Collection-Create-Verifikation erkennt sowohl den frühen Zustand ohne Zusatzindizes als auch vollständig indexierten Zustand; Transaction-Validator-/Indexschritte erkennen ihre späteren Up-/Down-Endzustände. Dropverifikation akzeptiert fehlende Collections. Down prüft sämtliche neuen Collections leer sowie völlige Abwesenheit von Transaction-Provenienz vor DDL. Unbekannte Zustände werden mehrdeutig/abgewiesen behandelt. Tatsächliche Resume-/Restore-/Kill-/Down-Garantien sind ohne echte DB-Ausführung weiterhin unbewiesen.

Unique-Revision-/Slot-/Parent-/Transaction-Zuordnungsindizes sind unabhängig vom manipulierbaren Accountfeld. Neue Snapshot-/Resolution-/Provenienzshapeprüfungen erhalten Legacyfelder und erlauben keine Provenienz auf Split-Kindern. Cross-Collection-/Account-/Kategorie-/Member-/Revisionreferenzen und Lifecycle/CAS müssen die späteren transaktionalen Domainwriter zusätzlich prüfen; Validatoren sind keine Fremdschlüssel. Bestehende Legacy-`recurrenceId` bleibt getrennt, keine geratenen Übernahmen.

Der bekannte Indexlisten-Reihenfolgefall wird als Mengenvergleich der vollständigen Definitionen behandelt, mit weiterhin geordneter Indexkey-Reihenfolge. Kein semantisches Indexlockern daraus ableiten. Der historische Modellvergleich projiziert ausdrücklich nur D05-Erweiterungen aus; ergänzende D05-Modell-/Index-/BSON-Tests bleiben dafür Pflicht und ersetzen keine historische Snapshotänderung.

## Nachweisstand und nächste Grenze

Implementierer meldet Docker im aktuellen Environment nicht auffindbar und keine verwertbaren Hostprüfbelege. Der Reviewer hat keine eigene Dockerverfügbarkeit oder DB-Erfolge behauptet. **Ohne echte isolierte Mongo-/Tools-/Migration-/Recovery-/Concurrencynachweise bleibt die D05-Gesamtabnahme BLOCKED; auch erfolgreiche reine Units/Build/Lint könnten das nicht ersetzen.** Keine echte DB-/Vollgateprüfung in diesem Zwischenreview bestätigt.

Nach Beseitigung der bestätigten Restpunkte und Infrastrukturblockierung sind vorhandene gezielte Tests, vollständiger vorgeschriebener Gate sowie unabhängige Vorab-/Schlussreviews erforderlich. Keine vorhandene Finanzdatenbank als Ersatz, keine Baseline-/historische Migration ändern, keine Schutzprüfung abschwächen. D04-Änderungen bleiben erhalten; keine neue Route/Ensure-Aktivierung, kein D06/D07, Commit, Push oder Deployment freigegeben.
