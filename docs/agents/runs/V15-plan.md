# V15 – Einzelnen Termin aussetzen und wieder freigeben

**Ausgangspunkt:** `feature/recurrences_2` auf `200ce848e15b06f21410eb709b6b2b304e200de8`, vor dem Plan sauber. D07, V09, V11 und [V14](V14.md) sind abgenommen. V14 hat den Buchungsweg für generierte Pendings geliefert.

**Fachliche Grundlage:** Originalplan 01, V15 und §25.V15, D-05 in §34 sowie §§59–61. SHA-256 wie im Quellenindex: `F92FD310AAD93B6C17520C3F149BEDCB09E14A8CBC6FBB1F4CC520CA7E18C2CA`. Ergänzend gelten [UC-R06 und §5](../../../../tobu-finance-agent-docs/04_Buchungsvorlagen_UseCases.md), [UI §0B.4–0B.6](../../../../tobu-finance-agent-docs/05_Buchungsvorlagen_UI_Spezifikation.md) und der [Recurrence-Vertrag](../../architecture/recurrence-contract.md).

## Was Nutzer danach tun können

| Ausgangslage                                                         | Aktion und Ergebnis                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eine generierte Buchung ist offen                                    | „Diesen Termin aussetzen“ zeigt eine Bestätigung. Bei geänderten Finanzdaten oder vorhandenen Teilbuchungen benennt sie den drohenden Verlust. Nach Bestätigung verschwinden die offene Hauptbuchung und ihre Teilbuchungen gemeinsam. Im Verlauf bleibt „Ausgesetzt“ sichtbar. |
| Eine Buchung ist bestätigt oder manuell zugeordnet                   | Die Buchung bleibt geschützt. Der Verlauf bietet die passende Buchungsansicht an.                                                                                                                                                                                               |
| Ein künftiger Termin einer aktiven Vorlage steht nur in der Vorschau | Aussetzen speichert den Ausnahmezustand für diesen Monat. Aufheben zeigt wieder „Geplant“. Beide Aktionen arbeiten ohne Zukunftsbuchung. Bei inaktiven Vorlagen bleibt die Vorschau lesbar.                                                                                     |
| Ein ausgesetzter Termin liegt im laufenden Kontomonat                | Beim Aufheben wählt der Nutzer ausdrücklich „Jetzt Buchung erzeugen“ oder „Ohne Buchung freigeben“. Erzeugen legt höchstens eine offene Buchung an. Freigeben speichert einen Zustand, der automatische Neuerzeugung verhindert.                                                |
| Ein ausgesetzter Termin liegt in der Vergangenheit                   | Die Ausnahme lässt sich aufheben. Eine automatische Nachbuchung erfolgt dabei nicht.                                                                                                                                                                                            |

Andere Fälligkeiten bleiben regulär. Der laufende Monat kommt aus der Serveruhr und der wirksamen Kontozeitzone.

## Umsetzung

1. Die vorgesehenen Konto-Endpunkte `skip` und `unskip` mit den vorhandenen Verträgen anbinden. Den Buchungszustand, die Berechtigung und die aktuelle Version vor dem Schreiben prüfen. Die Bestätigung muss zum tatsächlich angezeigten Stand passen, auch wenn zwischenzeitlich die offene Buchung oder ein Split geändert wurde.
2. Skip-Markierung, zulässiges Entfernen der Buchung samt Splits und Activity atomar verarbeiten. Für „Jetzt Buchung erzeugen“ die D07-Regeln zur eindeutigen Erzeugung wiederverwenden. Den bestätigten D-05-Schritt und seine Activity getrennt nachvollziehbar machen. Wiederholungen mit derselben Command-ID müssen denselben Ausgang liefern. Konkurrenz mit Ensure und Buchen darf nur konsistente Zustände hinterlassen.
3. Aktionen im Vorlagendetail, im vorhandenen Verlauf und in der Zukunftsvorschau ergänzen. Bei generierten offenen Hauptbuchungen führt die Buchungsliste zum Aussetzen statt zur allgemeinen Löschaktion. Die API schützt den regulären Löschpfad ebenfalls. Bei einem Konflikt lädt die UI den aktuellen Stand und verlangt eine neue Bestätigung.

## Geplante Dateien

Für die gemeinsame Erzeugung eines offenen Parents ist `apps/api/src/services/recurrence-generated-parent.ts` vorgesehen. `apps/api/src/services/recurrence-lifecycle.ts` stellt den vorhandenen Activity-Scope und die Autoritätsprüfung auch für V15 bereit. Die Bestätigung verwendet die ID und Mutationversion des angezeigten Parents. Der Server prüft beide gemeinsam mit der Vorlagenversion.

| Datei                                                                                                                                                                                                                      | Änderung                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/routes/recurrence-mvp.ts`                                                                                                                                                                                    | Bestehende Skip- und Unskip-Endpunkte mit Kontokontext und typisierten Fehlerantworten anbinden.                                                                        |
| `apps/api/src/services/recurrence-occurrence-actions.ts`                                                                                                                                                                   | Neuer Dienst für Zustandswechsel, bestätigte Entfernung, Replay und Activity.                                                                                           |
| `apps/api/src/services/recurrence-ensure.ts`                                                                                                                                                                               | Bei Bedarf die gemeinsame Erzeugung eines einzelnen fälligen Parents extrahieren. Der D07-Kontoeinstieg bleibt auf den aktuellen Monat beschränkt.                      |
| `apps/api/src/services/recurrence-detail.ts`                                                                                                                                                                               | Falls erforderlich die bestehende Leseprojektion um Informationen für wirksame Warnungen und Bestätigungen ergänzen.                                                    |
| `apps/api/src/routes/transactions.ts`                                                                                                                                                                                      | Allgemeines Löschen generierter offener Hauptbuchungen sperren und die Wechselwirkung mit dem bestehenden Buchungs-PATCH prüfen.                                        |
| `packages/contracts/src/recurrence-mvp.ts`, `apps/api/docs/openapi.yaml`                                                                                                                                                   | Vorhandene Schemas wiederverwenden. Falls die Bestätigung zusätzliche Angaben zum angezeigten Stand braucht, Vertrag und generierte API-Dokumentation gemeinsam ändern. |
| `packages/contracts/src/transactions.ts`                                                                                                                                                                                   | Falls für den Link erforderlich, die bestehende Leseprojektion um die serverseitig bestätigte Vorlagen-ID ergänzen.                                                     |
| `apps/web/src/app/accounts/recurrences/recurrence-occurrence-actions.service.ts`                                                                                                                                           | Neuer typisierter Client für Skip und Unskip.                                                                                                                           |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.ts`, `apps/web/src/app/accounts/recurrences/recurrence-detail.component.html`, `apps/web/src/app/accounts/recurrences/recurrence-detail.component.scss` | Kontextaktionen, Verlustwarnung, Monatswahl, Lade- und Fehlerzustände.                                                                                                  |
| `apps/web/src/app/transactions/transactions-page/transaction-list/transaction-list.html`, `apps/web/src/app/transactions/transactions-page/transaction-list/transaction-list.ts`                                           | Generierte offene Hauptbuchungen zum passenden Vorlagentermin führen.                                                                                                   |
| `apps/api/tests/integration/recurrence-v15-occurrence-actions.test.mjs`, `apps/web/tests/e2e/recurrence-v15-occurrence-actions.real.spec.ts`                                                                               | Vorgesehene neue Prüfdateien für Zustandswechsel, Konkurrenz und sichtbaren Ablauf.                                                                                     |
| `docs/agents/runs/V15.md`                                                                                                                                                                                                  | A/Q, Quellstand und Ergebnisse. Rohbelege und Manifest im externen V15-Archiv.                                                                                          |

Beim Implementierungsstart zuerst klären, welche bestehende Projektion die Warnung tragen kann und wie Änderungen an Parent und Splits die Bestätigung ungültig machen. Weitere benötigte Dateien vor ihrer Änderung hier ergänzen.

`apps/api/tests/integration/recurrence-v14-booking.test.mjs` prüft im bestehenden Herkunfts-Readback zusätzlich die für den Vorlagenlink gelieferte ID.

## Abnahme in einem gebündelten Lauf

- Isolierte ReplicaSet-Tests für IT-12/17/18/19 sowie R-EV-12/13/16. Dazu gehören doppelte Requests, echte Konkurrenz mit Ensure und Buchen, veraltete Bestätigung, Kontotrennung, Rollback sowie unveränderte Beträge und Events nach Ablehnung. Für künftige und vergangene Termine Transaktionszahlen vor und nach der Aktion vergleichen.
- Realbrowser für E2E-07 und den Skip-Teil von E2E-08 sowie GUI-09 und den V15-Anteil von GUI-06. Warnung und Abbruch, beide Entscheidungen im aktuellen Monat, Rückkehr in den Verlauf, Kontowechsel, mobile Bedienung und Tastatur prüfen. Die gerenderte Ansicht mit `list-detail-page.png` abgleichen.
- Vor dem Vollgate Docker, Browser, freien Speicher und Archiv prüfen. Gezielte Prüfungen und unabhängigen Schlussreview abschließen, dann einmal `npm run quality:full` starten. Die V14-Konfiguration mit serieller Integration und deaktiviertem Playwright-Video als belegten Ausgangspunkt verwenden. Bei absehbarer weiterer teurer Schleife den Prozesskontrollpunkt aus `AGENTS.md` anwenden.

**STOP nach der Planung.** V15-Implementierung erfordert ein eigenes GO. Die Produktfreigabe für automatisches Ensure bleibt eine separate Entscheidung.

## Freigegebene Gate-Korrektur

Der Lifecycle-Log zeigt wiederholte API-Neustarts während des ersten Contract-Watch-Builds. `scripts/workspace.mjs` baut die Contracts derzeit einmal vorab und startet danach den Watcher und die API ohne Barriere dazwischen. Die Gate-Korrektur lässt für Dev/Debug den Watcher einmal bauen und wartet auf dessen erfolgreiche erste Ausgabe. Nach dem Angular-Start prüft die Orchestrierung die API erneut, bevor sie die gesamte Umgebung als bereit meldet.

| Pfad                                             | Änderung                                                                                                        |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `scripts/watch-contracts.mjs`                    | TypeScript-Watcher mit strukturiertem Signal nach dem ersten Emit.                                              |
| `scripts/lib/startup.mjs`                        | Begrenztes Warten auf das Startsignal, mit Abbruch bei Prozessende.                                             |
| `scripts/workspace.mjs`                          | Startreihenfolge sowie IPC-Readiness für die gesamte Umgebung.                                                  |
| `scripts/verify-phase3.mjs`                      | Auf genau dieses Startsignal warten. Der Login bleibt ein einzelner echter Request mit unveränderter Assertion. |
| `scripts/tests/workspace-start.test.mjs`         | Watcher-Signal, gültige Ausgabe und fehlerhafte Erstkompilierung gezielt prüfen.                                |
| `docs/development.md`, `docs/agents/runs/V15.md` | Startreihenfolge und Gate-Nachweis dokumentieren.                                                               |

Zuerst Tooling, dann isoliertes Lifecycle, Paketierung und Artefakt prüfen. Die schon grüne Integration und Browser-Abdeckung bleibt als historischer Beleg erhalten. Ein vollständiger Nachlauf bindet die endgültige Abnahme an den korrigierten Stand.

Der beobachtete Windows-Start meldete außerdem ein Dateiereignis für unveränderten API-Quellcode bei neuer Zugriffszeit. Der Node-Watcher behandelt diese Art Ereignis wie eine Änderung. `scripts/workspace.mjs` verwendet deshalb den bereits im API-Paket eingesetzten `tsx watch`. Er berücksichtigt beim Neustart die Änderungszeit und beobachtet zusätzlich die kompilierten Contract-Dateien. Ein Tooling-Fall prüft Zugriffszeit, echten Edit und Debug-Option im isolierten Watcher-Prozess.

### Parallelität der Browserprüfung

Der V11-Mockfall bestand einzeln, nachdem er im Lauf mit sechs Workern beim Abbau des Browserkontexts ins Zeitlimit lief. `apps/web/playwright.config.ts` erhält eine optionale Worker-Grenze. `docs/development.md` dokumentiert die Einstellung. Zuerst wird die vollständige Mock-Suite mit zwei Workern geprüft. Bei Erfolg übernimmt der Vollgate dieselbe Einstellung. Testumfang, Assertions, Retries und Zeitlimits bleiben gleich.

### Bündelung der Realbrowser-Korrekturen

Im jüngsten Vollgate bestand V15. P04 erreichte seine Gesamtlaufzeit beim Kontowechsel, obwohl der Screenshot den richtigen Tokio-Zustand zeigte. Bei V13 kollidierte die Freigabe des künstlich verzögerten Requests mit der Entfernung der Route. `apps/web/tests/e2e/account-time-zone.real.spec.ts` teilt Antwortverlust und Konto-/Mobil-/Rollenprüfung in unabhängige Fälle. `apps/web/tests/e2e/recurrence-lifecycle.real.spec.ts` trennt den 409-Fall von der Deaktivierungsreise und ersetzt die feste Verzögerung durch eine gezielte Freigabe vor der 409-Antwort. Beide Dateien gemeinsam gegen die echte isolierte API prüfen. Zeitlimits, fachliche Assertions und HTTP-Vertragsprüfungen bleiben bestehen.
