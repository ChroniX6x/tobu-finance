# V11 – Verständlicher Umsetzungsplan

**Ziel:** Eine Buchungsvorlage aus der V10-Liste auswählen und ihre gespeicherten Details, den jüngsten Verlauf und die nächsten drei rein berechneten Termine nachvollziehbar anzeigen. **Umsetzung und Abnahme abgeschlossen;** dieser Plan dokumentiert den freigegebenen Umfang und die tatsächlich umgesetzte Lösung.

## Vorgefundener Stand

- Branch: `feature/recurrences_2`
- HEAD: `1090b01353222e9ed3e33bd9244f40d98c3dd365`
- Arbeitsbaum bei Planung: sauber
- V10-Run dokumentiert A-V10/Q-V10 als PASS auf einem früheren Dirty-Stand. Das ist ein historischer Nachweis, kein Nachweis für V11.
- D07-Datei enthält ältere Zwischenstände, aber auch einen ausdrücklichen Schlussabschluss mit A/Q-PASS und unabhängigem Review. Der D07-Code ist Vorfahr des aktuellen V10-Standes (`git merge-base --is-ancestor 6cbbc87... HEAD` erfolgreich); V10s vollständiges Gate lief auf diesem integrierten Stand. D07 gilt damit als nachgewiesene Voraussetzung; die alten Zwischenstände sind historische Fehl-/Checkpointbelege.
- Fachliche Originalquellen: Implementierungsplan 01, Use Cases 04 und UI-Spezifikation 05 im benachbarten `tobu-finance-agent-docs`-Verzeichnis. Der Originalplan bezeichnet V11 als „Hybriddetail und reine Zukunftsvorschau“ und nennt V10/D04/D07 als Voraussetzungen.

## Nutzerergebnis

- Desktop: Vorlagenliste mit kompaktem Detailbereich; die vorhandene Split-Ansicht dient als Stilvorbild, nicht als starre Pixelvorgabe.
- Mobil: Liste und Detail sind getrennte Ansichten; Zurück führt zur Liste und erhält deren Such-/Filterzustand.
- Das Detail zeigt den aktuellen Revisionsstand (Kategorie, Quelle, Zahler, Start, Rhythmus, Tag, optionale Notiz), nächste Fälligkeit, offene Hilfestellungen, bis zu fünf jüngste gespeicherte bzw. übersprungene Vorkommen sowie bis zu drei kommende Termine.
- Kommende Termine sind ausdrücklich Vorschau: sie werden berechnet, nicht angelegt. Bereits gespeicherte Skip-Marker werden sichtbar berücksichtigt. `dayOfMonth=null` bedeutet monatliche Fälligkeit ohne festen Tag. Inaktive Vorlagen erhalten keine aktive nächste Fälligkeit.
- Verlauf ist über einen Link erreichbar. Versionen-Link bleibt lesend. Schreibaktionen (Bearbeiten, Aktivieren/Deaktivieren, Löschen, Skip/Unskip) gehören nicht zu diesem Schritt; keine vorgetäuschten oder funktionslosen Buttons anzeigen.

## Geplante Umsetzung

1. **Voraussetzungen und Verträge abgleichen.** D07 A/Q samt Schlussreview sowie V10-/D04-/H08-/Event-Belege auf Reichweite und unveränderte Schnittstellen prüfen; nur betroffene Voraussetzungen erneut testen. Vorhandene Zod-Schemas und geplante Endpunkte in `packages/contracts/src/recurrence-mvp.ts` sowie `packages/contracts/src/endpoints.ts` prüfen und nur fehlende Felder ergänzen. OpenAPI und Vertragstests synchron halten.
2. **Schreibfreies Detail-Read-Model bauen.** Vorhandene V10-Projektion und D04-Terminberechnung wiederverwenden. Konto-ACL, gelöschte Vorlage, ungültige Kategorie und unvollständige Altdaten ausdrücklich behandeln. Detail-/Preview-GET darf weder Ensure auslösen noch Activity, Occurrence oder Transaction schreiben.
3. **API lesend anbinden.** Konto-gebundene Detail- und benötigte Verlauf-/Versionslesewege mit echter Auth-/Validierungsgrenze bereitstellen. Zugriff auf fremde Konten muss abgewiesen werden. Feature-Freigabe bleibt entsprechend dem vorhandenen Test-/Produktionsschutz geschlossen; keine unbeabsichtigte Produktionsaktivierung.
4. **Desktop und Mobil ergänzen.** Auswahl aus der V10-Liste, URL-Zustand und responsive Detailnavigation implementieren. Lade-, Leer-, Fehler- und Inaktiv-Zustände verständlich darstellen. Navigation und Verlauf müssen zum selben Konto und zur ausgewählten Vorlage gehören.
5. **Nachweise ergänzen.** Unit-Test des Read-Models; API-Integration mit Statusmix und ACL-Negativfällen; Web-/Komponententests; Mock-E2E mit vollständig abgefangenen Requests; Real-API-Browserfluss für Verlauf und Vorschau. Datenbankzählungen vor/nach Detail- und Preview-GET vergleichen.
6. **Gebündelt prüfen und abnehmen.** Erst Impact-Check und gezielte Regressionen, dann unabhängiger Schlussreview, danach vorgeschriebene vollständige Gates (`quality`, `test:integration`, `e2e:real`). Findings bündeln und vor dem Vollgate beheben. Evidenz im V11-Run und `V11-evidence/` ablegen; A-V11 und Q-V11 getrennt ausweisen.

## Review-Korrektur (innerhalb V11)

Der unabhängige Review bestätigte, dass lokale Vorgänger-Cursor nach Browser-Zurück/Weiter veralten können. Die Korrektur bindet den Vorgänger an den aktuellen Cursor: History-/Versionsantworten erhalten ein typisiertes `previousCursor`, die UI verwendet den Wert der aktuellen API-Antwort statt lokalen Cursorzustand. Änderungen sind auf folgende Dateien begrenzt:

- `packages/contracts/src/recurrence-mvp.ts` und `packages/contracts/tests/recurrence-mvp-examples.mjs`: Antwortvertrag und Beispiel aktualisieren.
- `apps/api/src/services/recurrence-detail.ts` sowie `apps/api/tests/integration/recurrence-v11-detail.test.mjs`: vorherige Seite deterministisch aus dem geprüften Offset/Limit bilden und Seite 1/2/3 nachweisen.
- `apps/web/src/app/accounts/recurrences/recurrence-detail.component.ts` und `.html`: lokale Cursorstacks entfernen; Zurück anhand des serverseitigen `previousCursor` steuern.
- `apps/web/tests/e2e/recurrence-list.spec.ts`: Browser-Zurück auf Cursorseite und anschließende UI-Zurücknavigation für Verlauf und Versionen absichern.
- Generiertes `apps/api/docs/openapi.yaml`; Run-/Evidence-Dokumentation.

Gezielte Prüfungen: Contracts, API-Integration und Mock-E2E; danach geänderter Typ-/Format-/Lint-Umfang, unabhängiger Review der Korrektur und erst anschließend `quality:full` einmalig.

## Geplante Dateien (an vorhandene Struktur angepasst)

| Datei | Änderung | Zweck |
| --- | --- | --- |
| `packages/contracts/src/recurrence-mvp.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/tests/recurrence-mvp-examples.mjs`, `apps/api/docs/openapi.yaml`, `scripts/check-contracts.mjs` | Detailantwort um offene Aufgaben ergänzen; Detail-/History-/Revisionsverträge aktivieren, Route abbilden und OpenAPI generieren | Ein gemeinsamer typisierter Vertrag statt paralleler DTOs |
| `apps/api/src/services/recurrence-list.ts`, `apps/api/src/services/recurrence-detail.ts`, `apps/api/src/routes/recurrence-detail.ts`, `apps/api/src/server.ts`, `apps/api/src/config/recurrence-features.ts` | Gemeinsame Statuszählung und read-only Projektion; konto-gebundene Detail-/Verlauf-/Versions-GETs, nur im isolierten Testpfad freigeschaltet | Keine automatische Aktivierung im Produktbetrieb |
| `apps/api/tests/unit/recurrence-detail.test.mjs`, `apps/api/tests/integration/recurrence-v11-detail.test.mjs`, `apps/api/tests/fixtures/activity-stack.mjs`, `scripts/test-stack.mjs` | Projektion, ACL, Statusmix, DB-Counts und isolierte Fixture-Schalter abdecken | Reale HTTP-/ReplicaSet-Nachweise ohne Finanzdaten |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.service.ts`, `recurrence-detail.component.ts`, `recurrence-detail.component.html`, `recurrence-detail.component.scss`, `recurrence-list.component.ts`, `recurrence-list.component.html`, `recurrence-list.component.scss`, `apps/web/src/app/transactions/transactions-page/transactions-page.ts`, `transactions-page.html`, `transactions-page.scss`, `transactions-page.routes.ts` | Detailzustand, Desktop-Split und mobile Detailroute mit Rückkehr zum Filterzustand | Nutzbare Desktop-/Mobilansicht innerhalb der bestehenden Buchungen-Unteransicht |
| `apps/web/tests/e2e/recurrence-list.spec.ts`, `apps/web/tests/e2e/recurrence-detail.real.spec.ts` | Bestehende Mock-Assertion an den neuen Detailpfad anpassen; echte API-Browserprobe hinzufügen | Verlauf, Vorschau, Zurücknavigation und keine GET-Schreibeffekte prüfen |
| `docs/agents/runs/V11.md`, `docs/agents/runs/V11-evidence/` | Lauf-/Review-/Gate-Nachweise ergänzen | A/Q, Dirty-Stand und Grenzen belegbar übergeben |

Die Dateiliste folgt dem bei GO geprüften Bestand; falls der Impact-Check eine zusätzliche betroffene Vertrags- oder Verbraucherdatei belegt, wird sie vor der Änderung hier begründet ergänzt.

## Abnahmekriterien

**A-V11:** Alle genannten Felder und Zustände stimmen; letzte fünf und nächste drei sind korrekt, ohne doppelte reale Buchungen; Skip ist sichtbar; Tag-null bleibt monatlich; inaktive Vorlage hat kein aktives `nextDue`; Verlauf ist erreichbar; Vorschau erzeugt keine zukünftige Buchung.

**Q-V11:** Reines Read-Model getestet; API-Integration deckt Statusmix und negative ACL-/Datenfälle ab; echte Browser-API zeigt Verlauf und virtuelle Vorschau; Datenbank-Counts vor/nach GET bleiben identisch. Keine Activity-, Occurrence- oder Transaction-Schreibvorgänge durch Detail oder Vorschau. Vollständige Pflichtgates und unabhängiger Schlussreview bestanden.

## Abschluss und Grenzen

- A-V11 und Q-V11 sind PASS; siehe [V11-Run](V11.md) und Review-/Gate-Nachweis unter `V11-evidence/`.
- Wenn D07-Nachweis oder andere Pflichtvoraussetzungen nicht kompatibel belegbar sind, Implementierung an diesem Punkt anhalten und die konkrete Lücke samt kleinstem nötigen nächsten Schritt melden.
- Keine Migration, keine Datenbereinigung, keine Mutation-Endpunkte und kein Übergang zu V12.
- Keine Commits. Bestehende Änderungen und Nachweise bleiben erhalten; kein Übergang zu V12.
