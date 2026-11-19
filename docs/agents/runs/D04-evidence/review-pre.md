# D04 – unabhängiger Vorabreview

18.11.2026. Reviewer `/root/p02_final_review`, getrennt von der Implementierung. **Vorabreview PASS, bereit für den vorgeschriebenen vollständigen17-Gruppen-Gate. A-D04=NOT-RUN, Q-D04=NOT-RUN.** Keine offenen bestätigten Findings. Keine Tests gestartet oder Produktdateien geändert; ausschließlich dieser Bericht geschrieben.

## Grundlage und Quellbindung

AGENTS/Leitfaden/P02-Retrospektive, D04-Plan/Run, Original01 §7/D04,25.D04,32 sowie neuere §§53–61 gelesen beziehungsweise verifizierten unveränderten Kontext wiederverwendet. Original01-Referenz SHA256 `f92fd310aad93b6c17520c3f149bedcb09e14a8cbc6fbb1f4cc520ca7e18c2ca`. Frühere P04-/Plattformabnahmen sind historische Voraussetzungen, keine schon bestandene D04-Gesamtprüfung.

Branch `feature/recurrences_2`, HEAD `d6e6fbb1bb2a29f7571707e23cf227844278925c`, Dirty=true. [source-start.json](source-start.json) bindet839 Quellen. Unabhängiger Vergleich mit den837 P04-Endquellen: sämtliche Bestandsquellen identisch, ausschließlich folgende neue Dateien:

- `apps/api/src/services/recurrence-schedule.ts`
- `apps/api/tests/unit/recurrence-schedule.test.mjs`

Alle839 aktuellen Dateihashes nochmals unabhängig verglichen: keine Abweichung. Gitindex leer. Keine Sharedverträge, öffentlichen Routen, Modelle, Validatoren oder Migrationen geändert. Architektur-/Run-/Plandokumentation entspricht dem tatsächlichen noch nicht verdrahteten Service.

## Fachlicher und technischer Review

- `isDue` verwendet Monatsabstand und Modulo relativ zum ursprünglichen Start, vor Start false; kein bookDate-/Skip-/Aktivitäts-/Cacheanker.
- `listUpcoming` springt direkt zum nächsten einschließlich zulässigen Monat und erzeugt ausschließlich drei oder vier Kandidaten, O(limit). Keine Schleife über vergangene Intervalle.
- Kanonische MonthKey-/UTC-Konvertierungen und bestehende Sharedfeldschemas werden wiederverwendet; weitere Arithmetik Luxon mit ausdrücklichemUTC. Intervalle1–600, Tag1–31/null, strikte Rechenfelder und Vorschaugrenze3/4 ohne Koerzierung.
- Tag wird pro Zielmonat gegen dessen Monatsende begrenzt; ursprünglicher Tag kehrt nach kurzem Monat zurück. Fehlender Tag bleibtnull, kein erfundenes Zahlungsdatum.
- Inklusive Untergrenze, historische Startanker, große Sprünge sowie Kalendergrenzen1000–9999 sind abgedeckt. Ungültige Eingaben oder Überlauf werfen kontrolliert, kein teilweise zurückgegebenes Ergebnis.
- Ergebnis ist synchron, wiederholbar, unabhängig von Clock/Defaultzone und fremden Resultatmutationen; Eingaben bleiben unverändert. Keine DB-/Auth-/Activity-/Netzwerkabhängigkeit und keine Anwendung an tatsächlichen Nutzdaten.

## Selbst gelesene Vorbereitung

[preparation.json](preparation.json) dokumentiert HEAD/Dirty und Exitcodes. Rohlogs unabhängig gelesen:

| Prüfung | Ergebnis |
| --- | --- |
| API-Build | Exit0, [build-api.log](build-api.log) / [Metadaten](build-api.json). |
| Vollständige neue Unitdatei | Exit0,8/8PASS,0Fail/Skip/Cancel, [unit.log](unit.log) / [Metadaten](unit.json). |
| Offizieller baselinebewusster Rootlint | Exit0; Source Safety und ESLint-/TypeScriptprüfung grün, [lint.log](lint.log). |
| Rootformat | Exit0, bestehende Baselines unverändert, [format-check.log](format-check.log). |

Die acht Unitgruppen enthalten unabhängige Goldentabellen und reproduzierbare Eigenschaften: Intervalle1/2/3/5/6/12/24/120/600,2024/2025Februar und Tage29–31/null, Start-/Jahresgrenzen, direkter Sprung1000→9750,9999-12/Überlauf, ungültige Typen/Werte, Unveränderlichkeit und voneinander unabhängige Resultate sowie Clock-/Defaultzonenvariation.

Seiteneffektbeleg ausdrücklich unit-only: isolierter Nodeprozess ohne Mongo-/JWT-Konfiguration, aktive Canary-Ablehnung zweier verbotener Imports, Importsperre gegen Builtins/andere Backend-/DB-/Authmodule und gesperrter Fetchpfad bei tatsächlich ausgeführter Berechnung. Kein erfundener HTTP-/Mongo-/Eventzählungsnachweis.

## Übergabe und Abnahmegrenzen

[protected-images.json](protected-images.json) sichert sieben bestehende P02-/P04-Bilder. Alle sieben aktuellen Hashes unabhängig mit dem Manifest verglichen: stimmen. Nach dem Realbrowsergate neue Ausgaben nach D04 archivieren und verifizierte ursprüngliche HEAD-Bytes wiederherstellen; historische Belege erhalten.

Nun ein vollständiges `npm run quality:full` mit allen17 Pflichtgruppen, Start-/Endhashbindung und nachfolgend unabhängigem Schlussreview. Gezielte Erfolge sind kein Gesamt-PASS. Unveränderte erfolgreiche Teilsuiten dafür nicht zusätzlich grundlos wiederholen.

IT-05/07/08/09 erhalten nur rechnerische D04-Teilnachweise; vollständiges IT-05 bleibt V08, IT-07/08/09 bleiben V11. Kein Persistenz-/Backfill-/Skip-/Ensure-Verhalten oder UI implementiert. Keine neue Route oder Aktivierung, keine D05-/Folgeschrittfreigabe, kein Commit/Push/Deployment oder Bestandsdatenzugriff. A/Q-Bericht und STOP nach D04 bleiben verpflichtend.
