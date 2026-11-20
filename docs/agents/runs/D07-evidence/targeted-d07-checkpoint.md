# D07 gezielter Lauf – Prozesscheckpoint

**Zeitpunkt:** 2026-11-19 (lokale Zeitzone Europe/Berlin)  
**Branch / HEAD:** `feature/recurrences_2` / `e456a2488c7cb2c9ca9c05c1ccfb78662ab72be2`  
**Arbeitsbaum:** dirty, alle Änderungen uncommittet; kein Commit, Reset, Stash oder Push. Der Lauf prüfte diesen Arbeitsbaum, nicht HEAD allein.

## Ausgeführte Prüfungen vor dem ReplicaSet-Lauf

| Prüfung | Ergebnis | Umfang / Grenze |
| --- | --- | --- |
| `npm.cmd run contracts:generate` | PASS | Shared-Contract-OpenAPI wurde nach `ROOT_FAILED` aktualisiert. |
| `npm.cmd run check:contracts` (lokal mit Sandboxfreigabe) | PASS | OpenAPI-Abgleich; 53 Routen und echte ESM-/Workspace-Grenzen. |
| `npm.cmd run test:contracts` | PASS, 49/49 | Contract-Tests einschließlich D07-Teilresultat. |
| `npm.cmd run typecheck --workspace=@tobu/api` | PASS | aktueller Service-/Writerstand. |
| `npm.cmd run build:api` | PASS | kompiliertes API-Artefakt für HTTP-Proben. |
| `npm.cmd run format:check` | PASS | Repository-Formatprüfung. |
| `npm.cmd run lint` | PASS | Source-Safety und ESLint/TypeScript-Regeln. |
| `node --test apps/api/tests/integration/recurrence-ensure.test.mjs apps/api/tests/integration/p03-contract-gate.test.mjs` | **FAIL, 7/8** | isolierte lokale Docker-ReplicaSets; ein bestätigter Statusfehler unten. Laufzeit ca. 369 s. |

## Ergebnisse des fehlgeschlagenen Laufs

Bestanden: P03 Fail-Closed/keine Writes; D07 Ensure-/Idempotenz-/Lost-Commit-Reply; Notiz-/Booked-/ManualLinked-/Korruptslot-Prüfung; Throw-Rollback; echter späterer Root-Insertfehler mit erhaltenem früherem Commit; Entzug direkt nach HTTP-Auth; Entzug nach Service-Autorisierung vor Schreib-Fence; Prozessabbruch mit Exit 86 und vollständigem DB-Readback.

Fehlgeschlagen: `D07 serializes P04 calendar, root revision and competing skip/release writes`, Assertion in `apps/api/tests/integration/recurrence-ensure.test.mjs:441`: Bei gleichzeitiger Root-/Revisionsänderung kam für den Root `ROOT_FAILED`, erwartet war `VERSION_STALE`. P04-Grenzfall/Owner-POST, Skip- und Release-Unterproben erreichten in dieser Testfunktion keinen bestätigten Gesamt-PASS, weil die Assertion zuvor abbrach.

## Diagnose und nächster Schritt

Der Service prüft die Root-/Revisionsversion im Transaktionscallback. Ein echter Concurrent-WriteConflict kann jedoch als generischer Fehler bis zum äußeren Catch gelangen. Dort wird der fehlende Slot aktuell als `ROOT_FAILED` statt als stale Root ausgegeben. Der gezielte Fix ist, im Catch den aktuellen Root im autorisierten Snapshot gegen den vorab gelesenen `mutationVersion`-/`currentRevisionId`-Stand zu prüfen; bei Deaktivierung/Änderung `blocked/VERSION_STALE` melden. Anschließend die fehlgeschlagene Race-Funktion isoliert gezielt wiederholen, bevor erneut ein Vollgate erwogen wird.

**Alternative:** D07 mit diesem bestätigten Einzelbefund und `A-D07=NOT-RUN`, `Q-D07=NOT-RUN` pausieren; keine Aussage über abgeschlossene P02/D07-Abnahme.

Dateihashes auf dem geprüften Stand:

| Datei | SHA256 |
| --- | --- |
| `apps/api/src/services/recurrence-ensure.ts` | `be674f0b22a6e994a27a55b6e1dc85c1315941a64e29aba37117b129f51dc3ed` |
| `apps/api/src/services/activity-writer.ts` | `05084c736512c1e7d599d0b9f87427d8bc584588977fe9f1ff624abd1e621dc0` |
| `apps/api/tests/integration/recurrence-ensure.test.mjs` | `d511588ef37178c557bd5e1af6ea6a36b5c26e3d4aeb2a5991b44a2803f2fc64` |

Die Hashes beziehen sich auf die Dateien zum Zeitpunkt dieses Laufs; Änderungen danach benötigen neue Hashes und neue Prüfbelege.

## Gezielt wiederholt nach Korrektur

Der Catch-Pfad wurde korrigiert: Im selben autorisierten Snapshot wird zuerst `existingOutcome` gelesen; nur ohne Occurrence führt ein geänderter/inaktiver Root zu `blocked/VERSION_STALE`, sonst bleibt `ROOT_FAILED` der generische Fehlerausgang. So wird kein bereits committeter Parent durch eine spätere Rootänderung verdeckt.

| Prüfung | Ergebnis |
| --- | --- |
| `npm.cmd run typecheck --workspace=@tobu/api` | PASS |
| `npm.cmd run format:check` | PASS |
| `npm.cmd run lint` | PASS |
| `npm.cmd run build:api` | PASS |
| `node --test --test-name-pattern="D07 serializes P04 calendar" apps/api/tests/integration/recurrence-ensure.test.mjs` | PASS, 1/1; P04-Owner-POST an der Wirksamkeitsgrenze, Root-Revisionskonflikt, Ensure-vs-Skip und Ensure-vs-Release; ca. 56 s. |

Die aktuelle Datei `apps/api/src/services/recurrence-ensure.ts` hat SHA256 `51583fa0aa5afd1780e1956d5318f19672b8084526fb2e7484fdd55189735a61`; ActivityWriter und Integrationstest haben dieselben Hashes wie oben. Branch/HEAD und dirty Status blieben unverändert. Der erste 7/8-Lauf bleibt als historischer Fehlversuch dokumentiert; die gezielte Wiederholung ist ein neuer PASS-Beleg. `quality:full` und unabhängiger Schlussreview sind zum Zeitpunkt dieses Nachtrags noch offen.
