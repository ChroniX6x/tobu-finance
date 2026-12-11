# V13 – Vorlage aktivieren und deaktivieren

**Status:** GO V13 erteilt; Teilumsetzung liegt uncommittet vor. Docker/Compose und Edge sind erreichbar. Nach unabhängigen Review und zwei gezielten Fehlversuchen im Current-Choice-Aktivierungspfad am Prozess-Checkpoint pausiert. Siehe [V13-Zwischenbericht](V13.md); kein A/Q-PASS.

## Ausgangslage

- Branch: `feature/recurrences_2`
- HEAD: `8c211da3f9bc3e818c8c14a796c949e08af5a489` (`chore: archive agent run evidence outside repository`)
- Arbeitsbaum bei Planbeginn: sauber.
- V12 ist mit A/Q PASS belegt und als `f8c5e4c6dc629f2a66e91ac77123b59b836a8d1b` committed. Das vollständige Gate war an seinen tatsächlichen Prüfstand `52e7bbad7390399fba16c501ea792b33af283b13`, `dirty=true`, gebunden; es wird nicht als Prüfung des späteren Cleanup-Commits dargestellt.
- Der nächste Schritt ist laut lokalem Originalplan V13. Voraussetzungen V10–V12 und D07 sind in den Run-Berichten als abgeschlossen dokumentiert. Vor Coding den konkreten Lifecycle-/CAS-Vertrag in `docs/architecture/recurrence-contract.md` und die V13-Anforderungen erneut am dann aktuellen HEAD prüfen.

## Fortsetzung nach Prozess-Checkpoint (23.11.2026)

Zusätzliche Bündelung vor dem nächsten Vollgate: den vollständigen Activate/Ensure-Wettlauf im ReplicaSet-Test prüfen, den Listenstatus während einer Mutation sperren und stale Fehler sichtbar belegen. Beim erneuten UI-Impact-Check auch den Detailpfad prüfen: Abbruch der aktuellen Monatswahl muss Busy zuverlässig beenden, ein `409 VERSION_STALE` den angezeigten Detailstatus aktualisieren und verspätete Pending-Vorschauen dürfen nach Konto-/Vorlagenwechsel nicht in einem anderen Detaildialog erscheinen. Die letzte Anforderung wird mit einem gezielt verzögerten Read im isolierten Realbrowser nachgewiesen. Diese gezielten Korrekturen und Prüfungen gehören weiterhin zu V13; kein Commit und kein Phasenwechsel.

## Ziel in einfachen Worten

Nutzer sollen eine Buchungsvorlage gezielt deaktivieren und später wieder aktivieren können. Deaktivieren stoppt neue automatische Vorkommen, lässt vorhandene Pending-/Booked-Buchungen und deren Finanzwerte unangetastet und zeigt betroffene offene Buchungen mit Links. Reaktivieren setzt den ursprünglichen Startanker und Rhythmus fort. Es gibt keine rückwirkenden Nachholbuchungen; nur wenn im aktuellen Monat ein fälliges Vorkommen fehlt, muss die UI die ausdrückliche Wahl „jetzt erzeugen“ oder „diesen Monat auslassen“ einholen.

Der Statuswechsel ist eine eigene Aktion im Vorlagenlisten-Menü und im Detailkopf, kein Schalter im Editformular und kein dritter „Pause“-Status. Eine echte Aktiv-/Inaktiv-Änderung erzeugt genau ein zentrales Account-Activity-Event, aber keine neue Konfigurationsrevision. Wiederholungen, No-op, stale Versionen, fehlende Berechtigung und Rollback erzeugen kein zusätzliches Event und keine fremden Konto-Nebenwirkungen.

## Verbindliche Anforderungen

- Separate Activate-/Deactivate-Commands mit Account-ACL und erwarteter Versions-/Zustandsprüfung; bei Konflikt ein verständlicher `409`-Pfad statt blindem Retry.
- **Owner und zugeordnete Member dürfen Activate/Deactivate ausführen.** Der spätere, recurrence-spezifische D-01/DEC-0027-Vertrag (§29.3 und §30) präzisiert und ersetzt die ältere pauschale Owner-only-Zeile aus `roles-and-access.md`/AUTH-006. Nur vollständiges Delete und Revision-Discard sind in diesem Rollenvertrag Owner-only; diese Aktionen sind kein V13-Umfang. V13-Commands verwenden daher `requireAccountContext` wie die anderen regulären Vorlage-Änderungen, nicht `requireOwnerContext`.
- Outsider, globaler Admin ohne tatsächliche Kontomitgliedschaft, gesperrter User und falsch zugeordneter Principal dürfen keinen Statuswechsel ausführen. Rollenwechsel/Entzug parallel zur Mutation darf keine Status- oder Activity-Writes durchlassen. Bestehende Create/Edit- und Legacy-Routen werden nicht pauschal auf Owner-only geändert.
- Domainänderung und Activity atomar in derselben Mongo-Session. Statusversion/CAS gemäß bestehendem P03-Vertrag; `currentRevisionId`, Revisionsordinal und unveränderliche Konfigurationshistorie bleiben unverändert.
- Deaktivieren: keine neue Ensure-Generierung danach; vorhandene Pending, Booked, Splits, Occurrences, Links und Finanzsummen bleiben erhalten. Keine Serie von künstlichen Skip-Einträgen.
- Reaktivieren: ursprüngliche Konfiguration und den ursprünglichen Start-/Intervallrhythmus nutzen. Kein Backfill vergangener Monate. Vorhandenen aktuellen Slot/Skip korrekt wiederverwenden; bei aktuell fälligem, fehlendem Slot genau eine bewusste Create-/Skip-Entscheidung.
- Race zwischen Ensure und Statuswechsel real mit Mongo-Session/ReplicaSet prüfen: vor der Deaktivierung bereits erfolgreich erzeugte Buchungen bleiben bestehen; nach erfolgreicher Deaktivierung darf kein späteres Vorkommen entstehen. Reaktivierung und paralleles Ensure dürfen weder Duplikat noch rückwirkende Materialisierung erzeugen.
- UI: nur für den aktuellen Zustand passende Aktion anzeigen; vor Deaktivierung Konsequenz und offene Pending mit direkten Links nennen; Reaktivierungsdialog erklärt ausbleibendes Backfill. Abbruch, doppelte Klicks, Ladefehler und `409` korrekt sichtbar behandeln.
- Die bestehende Aktivitätsdomäne und deren Writer/Contracts verwenden. Keine separate Lifecycle-Historie, keinen zweiten Eventwriter und keine neue generische Command-Plattform anlegen.
- Produktseitiges automatisches Account-Entry-Ensure nicht aktivieren; V13 autorisiert nur die explizite Statusaktion und eine dafür ausdrücklich bestätigte Current-Create-/Skip-Wahl.
- `recurrenceAvailabilityGate` außerhalb des isolierten Tests geschlossen lassen; `implemented`/`enabled` nicht freischalten. Keine Veränderung von `accountEntryEnabled` oder `autoEnsureEnabled`.

## Geplante Arbeit und betroffene Dateien

| Bereich                | Vorgesehene Dateien                                                                                                                                                                   | Zweck                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verträge und API       | `packages/contracts/src/recurrence-mvp.ts`, `apps/api/docs/openapi.yaml`, `apps/api/src/routes/recurrence-mvp.ts`, neuer Lifecycle-Service in `apps/api/src/services/`                | Vorhandene V13-Contractschemata/Operations gegen aktuellen P03-Vertrag verifizieren und falls nötig vervollständigen; Activate/Deactivate mit Accountmitgliedschaft und statusgebundenem CAS routen; bestehende Domain- und Activity-Writer wiederverwenden. Kein Owner-Guard gegen D-01 und keine Änderung der separaten Legacy-API. |
| Datenmodell und Events | `apps/api/src/models/RecurrenceRoot.ts`, `apps/api/src/services/recurrence-activity.ts`, bestehende Activity-Contracts                                                                | Prüfen, ob vorhandene `isActive`/`mutationVersion`-Felder und Eventcodes ausreichen. Nur begründete Änderungen; keine Revisionserzeugung beim Statuswechsel.                                                                                                                                                                          |
| API-Tests              | neue Lifecycle-Unit-/Integrationstests unter `apps/api/tests/unit/` und `apps/api/tests/integration/`; vorhandene Activity-Fixtures nur bei Bedarf                                    | IT-28/29, R-EV-07/08, Owner- und Member-PASS sowie Outsider-/Admin-ohne-Mitgliedschaft-/gesperrter-User-NEGATIV (jeweils 0 Writes), Ereignisatomizität, No-op/409, Pending-/Booked-/Split-Erhalt, Race und kein Backfill gegen isolierte lokale ReplicaSet-DB belegen.                                                                |
| UI                     | `apps/web/src/app/accounts/recurrences/recurrence-list.component.ts`, `.html`, `.scss`; `recurrence-detail.component.ts`, `.html`, `.scss`; ggf. neuer kleiner Status-Command-Service | Listenmenü und Detailkopf, Pending-Hinweis/Links, Bestätigungs- und Konfliktzustände sowie korrekte Aktualisierung von Liste und Detail. Im Editformular keinen Aktiv-Schalter ergänzen.                                                                                                                                              |
| UI-Tests               | betroffene Komponenten-/Mock-E2E-Tests und neuer Real-API-Browserfall unter `apps/web/tests/e2e/`                                                                                     | Aktion für aktiv/inaktiv, Bestätigen/Abbrechen, stale Fehler, mobile Bedienung und echten Status-/Activity-Readback abdecken.                                                                                                                                                                                                         |
| Übergabe               | `docs/agents/runs/V13.md`; Rohbelege in `../tobu-finance-support/agent-runs/V13/evidence/`                                                                                            | Tatsächlichen A/Q-Status und Grenzen festhalten; Run-Manifest nach `docs/agents/runs/evidence-archive.md`.                                                                                                                                                                                                                            |

Die Dateiliste ist eine gezielte Startprognose. Der Impact-Abgleich bestätigt: Contract-Schemas, Operationen und Eventcodes sind bereits vorhanden; Root besitzt `isActive`/`mutationVersion`; Ensure verifiziert Aktivstatus und Mutationversion innerhalb der Transaktion; Availability-Gate bleibt produktiv geschlossen. Es fehlen die Lifecycle-Handler/-Mutation, ihre echten Transaktions-/Browsernachweise und UI-Aktionen. Die Lifecycle-Mutation kann sich am atomaren Activity- und CAS-Muster aus `recurrence-update.ts` orientieren; keine Migration oder neue Contractfelder sind begründet. Die konkreten Testpfade/Fixtures werden vor Implementierung weiter geprüft.

## Prüf- und Abnahmeplan

1. Vorab einmal Verträge und Consumer abgleichen: V13 im Originalplan §25/V13, UC-R03, IT-28/29, GUI-03/08, R-EV-07/08; bestehende P03-CAS-/Activity-Architektur; reale `isActive`-/Version-/Ensure-Pfade. Danach eine Wirkungsmatrix von Statusschema über API/UI bis Fixtures und Runner festhalten.
2. Nach gebündelter Implementierung gezielt Contract-/Unit-, API-Integration- und Web-Komponenten-/Mock-Regressionen ausführen. Bei DB-Writes zwingend vorhandenen isolierten ReplicaSet-Teststack verwenden; niemals persistente Entwicklungs-/Finanzdaten.
3. Vor Vollgate alle bekannten Findings korrigieren, Real-API-E2E mit Owner/Member/Fremdkonto, Desktop/Mobil und den zentralen Statusfällen abschließen. Sicherstellen, dass der Test wirklich Pending- und Booked-/Split-Daten, Eventanzahl, Revisionen sowie Ensure-Race vor/nach dem Wechsel misst.
4. Danach `npm run test:integration`, `npm run e2e:real` und einmal `npm run quality:full` vollständig und ohne ausgelassene Pflichtgruppen ausführen. Gate an tatsächlich geprüften HEAD plus Dirty-Status binden.
5. Unabhängigen Read-only-Schlussreview durchführen. Alle Rohlogs, Reports und Screenshots extern archivieren, Hashed Manifest pflegen und nur kurze Run-Zusammenfassung im Repository halten.

**Stoppgrenze:** Dieses Dokument plant V13. Es ist keine Implementierungsfreigabe. Nach Planabgleich und Nutzerfreigabe V13 ausführen; danach separates A/Q-Ergebnis berichten und stoppen. Kein automatischer Übergang zu V14.

## Quellenbindung

Geprüfte lokale Originale aus `C:\Users\hoffm\Documents\DevProjects\tobu-finance-agent-docs`:

| Quelle                                        | Gelesener Bereich                                                                   | SHA-256                                                            |
| --------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `01_Buchungsvorlagen_Implementierungsplan.md` | V13 / §25.V13, IT-28/29, GUI-08, R-EV-07/08, §§53.5–53.8, §57.5, §61 Prozessbindung | `F92FD310AAD93B6C17520C3F149BEDCB09E14A8CBC6FBB1F4CC520CA7E18C2CA` |
| `02_Date_Month_Implementierungsplan.md`       | bestehender CURRENT-/Accountzonenvertrag für die aktuelle Monatsentscheidung        | `C14D32716B4793DCF03F85750420D53727BFE1FCFAE04DA9FAE6FAE367D75D56` |
| `03_Eventsystem_Implementierungsplan.md`      | vorhandener E00–E09-Activity-Writer und Event-/Actor-/Atomizitätsregeln             | `59B884DBE9B447E3C894D18876B7F22D49F924BADB66547943AC83267EEF8BE9` |
| `04_Buchungsvorlagen_UseCases.md`             | UC-R03; bestehende Pending/Booked erhalten, kein historisches Nachholen             | `648FA8E971C4A3BC809C660B6DB2D17D959ABB97CDBCC21A4AAF7766C8057B59` |
| `05_Buchungsvorlagen_UI_Spezifikation.md`     | UC-R03-UI und GUI-08 Statusaktionen/Fehler-/Abbruchverhalten/Pending-Links          | `E022816A0B83BD5D93A745F212B19CF811C6CC06C98FACE920271E65B9AA3892` |

Zusätzlich geprüft: `docs/migration/open-issues.md` AUTH-006 und `docs/migration/roles-and-access.md`, `docs/agents/runs/P03.md`, V12-Run/Plan und `docs/architecture/recurrence-contract.md`. Der ältere allgemeine Owner-only-Eintrag ist für Recurrence-Activate/Deactivate durch die spätere und spezifischere D-01/DEC-0027-Rollenmatrix (§29.3/§30; Operation role `member`) überholt; nur Delete/Discard bleiben Owner-only. Das konkrete Testset prüft Member-PASS und fehlende Kontomitgliedschaft NEGATIV.
