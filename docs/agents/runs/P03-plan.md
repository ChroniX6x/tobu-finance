# P03 – Vorabplan und Umsetzungsstand

**Status16.11.2026:** Nach Vorlage dieses Plans ausdrücklich `GO P03` erteilt. P03 umgesetzt, vollständiger Abschlusslauf und unabhängiger Schlussreview PASS; [A/Q und Nachweise](P03.md). Commitverbot eingehalten, Änderungen uncommittiert. STOP vor P04. Die folgenden vorbereitenden Prüf-/Risikoaussagen dokumentieren die ursprüngliche Planung; tatsächlicher Abschlussstatus steht im Run.

**Ausgang:** `feature/recurrences_2`, HEAD `257e7ad11245a537e6850eb9a1369635c784ace6`, beim Einstieg clean. P02 ist unabhängig A/Q PASS; sein Vollgate wurde auf dem damaligen dirty Stand052fd94 geprüft, nicht als neuer CI-Lauf für257e7ad. H08/E09 und deren verbleibende Grenzen sind im P02-Run verknüpft. Plan01 ist gegenüber dem bereits gelesenen Original unverändert: SHA256 `f92fd310aad93b6c17520c3f149bedcb09e14a8cbc6fbb1f4cc520ca7e18c2ca`.

## Ziel und Lösungsweg

Den bereits freigegebenen Architekturvertrag (Plan01 P03/25.P03, maßgeblich §§53–61 und DEC-0052) in ein kompaktes ADR, gemeinsame ausführbare Zod-/TypeScript-Verträge, Beispiele und eine vollständige Testzuordnung überführen. Bestehende Kalender-/BankDate-Helfer, Accountrechte und Activity-Verträge wiederverwenden. Legacy-Recurrence-Verträge erhalten; neue MVP-Verträge ausdrücklich unterscheiden. Ein serverseitiges Verfügbarkeitsgate bleibt standardmäßig AUS und verhindert ungeprüfte neue Writes.

P03 baut keine Rhythmusengine, Persistenzmodelle/Migrationen, Kontozeitzonenfunktion, Ensure-Domain oder Vorlagenoberfläche. Diese gehören zu P04/D/V. Bestehende geschützte Legacy-Routen werden nicht pauschal abgeschaltet.

## Schritte

1. P02-Quellbindung zum aktuellen HEAD und einschlägige H08-/E09-Voraussetzungen prüfen. Im ADR Felder, Zustände, Rollen, Kalender, Revision/Tombstone, Herkunft versus Zuordnung, CAS/Proof/Retry, Fehler und Activity festlegen. Bestätigte Fachentscheidungen nicht erneut zur Wahl stellen.
2. Gemeinsame Schemas samt positiven/negativen JSON- und Typbeispielen umsetzen. Wirkungsmatrix: Schema → Consumer → Fixture → Statuscode → bestehender Vertrag. Geplantes Endpointinventar klar von tatsächlich registrierten Routen trennen.
3. Default-AUS-Gate mit Auth-/Accountgrenze und echten Nichtmutationsproben anschließen. Keine Fachimplementierung hinter einem einschaltbaren Flag vortäuschen.
4. Gezielte Prüfungen und unabhängigen Vorabreview abschließen, bekannte Fehler bündeln/beheben, Quellen einfrieren; erst dann vorgeschriebenen Vollgate und unabhängigen Schlussreview durchführen. A/Q getrennt dokumentieren, STOP vor P04.

## Geplante Dateien

Neue Pfade sind Planung, keine behaupteten Bestandsdateien. Vor weiteren notwendigen Dateien diesen Plan begründet ergänzen.

| Datei | Geplante Änderung und Grund |
| --- | --- |
| `docs/architecture/recurrence-contract.md` (neu) | Kanonisches ADR mit Payload-/Responsebeispielen, Zustands-/Rollen-/Fehler-/Retrymatrix; technische Konkretisierung der bestätigten Regeln. |
| `packages/contracts/src/recurrence-mvp.ts` (neu) | MVP-Konfiguration, Revision, sparse Occurrence, Herkunft/Zuordnung, Readmodels, Fachcommands und Fehler; vorhandene Calendar-/Activity-Schemas importieren. |
| `packages/contracts/tests/recurrence-mvp-examples.mjs` (neu) | Ein gemeinsamer Beispielsatz für gültige/ungültige Requests und Responses. |
| `packages/contracts/tests/recurrence-mvp.test.mjs` (neu) | Striktheit, Nullability, Geld/Intervall1–600, Carrier, Fachchoices, Rollen-/Versionsmetadaten und Schema-Parität prüfen. |
| `packages/contracts/tests/types.ts` | TypeScript-Negativfälle ergänzen; keine parallelen Frontend-DTOs. |
| `packages/contracts/src/endpoints.ts` | Nur tatsächlich angeschlossene P03-Verfügbarkeitsgrenzen erfassen; spätere Fachrouten im ADR inventarisieren, nicht als implementiert ausgeben. |
| `apps/api/src/config/recurrence-features.ts` (neu) | Serverseitige Default-AUS-Konfiguration und klare Grenzen für spätere UI-/Write- und Auto-Ensure-Aktivierung. |
| `apps/api/src/routes/recurrence-availability.ts` (neu) | Enger autorisierter Verfügbarkeitsabschluss ohne Domainwrites; noch kein Ensure-/CRUD-Service. |
| `apps/api/src/server.ts` | Gate in bestehende Auth-/Account-/Routerreihenfolge einbinden, ohne Legacy-ACL zu verändern. |
| `scripts/check-contracts.mjs` | Neue tatsächliche Availability-Route dem Accounts-Mount zuordnen; unabhängige vollständige Routecoverage erhalten. |
| `scripts/generate-openapi.mjs` | MVP-Schemas als ausdrücklich geplante OpenAPI-Components aus derselben Zod-Quelle erzeugen; keine erfundenen implementierten Fachpfade. |
| `apps/api/tests/unit/recurrence-features.test.mjs` (neu) | Defaults und erlaubte Konfiguration prüfen. |
| `apps/api/tests/integration/p03-contract-gate.test.mjs` (neu) | Echte JWT-/HTTP-/isolierte Mongo-Proben: Flag AUS, fremde/unknown Accounts,0Domain-/Eventwrites. Vorhandene Fixtures/Runner wiederverwenden. |
| `apps/api/docs/openapi.yaml`, `docs/architecture/api-endpoints.md` | Aus dem bestehenden Generator aktualisieren; tatsächliche und geplante Verfügbarkeit eindeutig ausweisen, Routecoverage nicht umgehen. |
| `docs/architecture/contracts.md`, `docs/development.md` | Neue Contractimporte und tatsächliche Gate-Konfiguration/Nichtverfügbarkeit dokumentieren. |
| `docs/agents/runs/P03.md`, `docs/agents/runs/P03-evidence/` (neu) | A/Q, Quellbindung, Testzuordnung IT01–40/E2E01–10/GUI01–17 sowie relevante R-EV/EIT/TZ-Layer, Commands/Exits und Reviewbelege. Spätere Domainfälle ausdrücklich NOT-RUN. |

## Prüfungen und offene Punkte

Vor Code: genaue Gate-Pfade, Fehlerantwort und Anschluss an das bestehende Proof-/Endpointinventar im ADR präzisieren; erforderlichenfalls Dateiliste ergänzen. Kein neuer generischer Commandbus, keine zweite Event-/Kalenderquelle, keine Änderung angewandter Migrationen. P04-Zeitregel nur kontraktuell beschreiben, nicht aktivieren. Aktuelle CI-/Umgebungsverfügbarkeit ist noch nicht geprüft und kein PASS.

Früh: gezielte Contract-/Typ-/Gate-Tests, vorhandene Auth-/Activity-Regressionen nach Wirkungsmatrix, Format/Types und unabhängiger Vorabreview. Abschluss gemäß P03: `test:contracts`, `check:contracts`, `typecheck`, echte `test:integration` und `quality:full`; über den Vollgate vollständig abgedeckte Gruppen nicht doppelt starten. Keine UI-/Migrationsabnahme ohne entsprechende Implementierung behaupten.

Bei absehbaren weiteren kostspieligen Schleifen, spätestens nach zwei erfolglosen Korrekturen derselben Ursache oder einem zweiten fehlgeschlagenen/unterbrochenen Vollgate: Belege sichern, geänderten Ablauf mit Alternative vorlegen, Nutzerentscheidung abwarten. Keine Fortsetzungsschleife währenddessen.

## Konkretisierung vor Umsetzung

Früher unabhängiger Designreview bestätigt den schlanken Slice. Ein tatsächlich implementierter GET `/api/accounts/:accountId/recurrence-availability` meldet für berechtigte Nutzer ausschließlich unreife/deaktivierte Funktionalität. Vorgeschaltete serverseitige Sperre für `/api/accounts/:accountId/recurrences` liefert404/0Writes. Beide Fähigkeiten bleiben in P03 fest AUS; kein Env-Schalter kann fehlende Domainimplementierung aktivieren. Alte Legacy-Routen bleiben geschützt und kompatibel.

Geplante Actions und Request-/Response-Schemas stehen gemeinsam in `recurrence-mvp.ts`; der Generator publiziert sie als Contract-only-Components/Metadaten, nicht als tatsächlich implementierte OpenAPI-Paths. CAS/Intent-ID werden mit bestehenden428-/Creation-/Mutation-Proofs verbunden; kein zweiter Bus oder Receiptstore. Zusätzliche Pfade im Evidenzordner sind ein wiederverwendbarer Prüf-/Hashstarter sowie Vorab-/Schlussreview. Keine neuen UI-Dateien oder Migrationsquellen vorgesehen.
