# Zwischentask – Zuverlässige parallele Testläufe

**Reihenfolge:** Auf Nutzerfreigabe vorgezogen. V16 ist in `60c6d7a` separat gesichert, seine Qualitätsabnahme ist offen. Der Infrastrukturteil bekommt einen eigenen Commit. V17 bleibt offen. [Vorabplan](test-infrastruktur-plan.md).

## Ausgangslage

Der erste V16-Vollgate bestand alle 184 Mock-Browsertests in 6,3 Minuten. Im nächsten Lauf dauerte dieselbe Gruppe mit zwei Workern 15,8 Minuten und meldete fünf Fehler. Vier Fälle warteten auf UI- oder Request-Zustände, ein Fall meldete `ERR_NETWORK_CHANGED`. Die Ursache ist offen. Der separat reproduzierte Lifecycle-Timeout wurde bereits für die beiden betroffenen Setup-Aufrufe eingegrenzt. V15 dokumentiert weitere umgebungsabhängige Abbrüche. [V16](V16.md) · [V15](V15.md).

## Auftrag

1. Auf identischem Quellstand eine vergleichbare Baseline mit einem Worker und mindestens zwei parallelen Workern erfassen. Auf einem langsameren Rechner oder unter einer reproduzierbaren CPU-/I/O-Last messen. Pro Fehler unterscheiden, ob eine Assertion, eine fehlende UI-Synchronisation, ein gemeinsam genutzter Zustand, der lokale Server, der Browser oder die Testumgebung ausgewichen ist.
2. Die tatsächlichen Engpässe im Mockbrowser, Realbrowser und Integrationsrunner prüfen. Ports, Browserzustand, temporäre Pfade, Datenbanken, Container und Testdaten auf geteilte Ressourcen untersuchen. Serialisierte Prüfungen nur dort belassen, wo nachweislich eine exklusive Ressource oder eine Reihenfolge erforderlich ist. Für isolierbare Arbeit bleibt Parallelität möglich.
3. Bestätigte Ursachen gebündelt beheben. Tests auf die konkrete Antwort und den gerenderten Zustand synchronisieren. Start und Abbruch von Prozessen eindeutig protokollieren. Eine reproduzierbare Umgebungsstörung als solche ausweisen. Assertions, Testabdeckung und Datenbankisolation erhalten. Pauschale Retries und globale Timeout-Erhöhungen gehören nicht zu diesem Auftrag.

## Abnahme

- Derselbe Quellstand besteht zwei aufeinanderfolgende vollständige Läufe unter einer dokumentierten langsameren Umgebung oder reproduzierbaren Last, mit parallelen Workern in den dafür vorgesehenen Gruppen. Workerzahl und Laufzeit jeder Gruppe sind nachvollziehbar. Ein serieller Vergleich dient der Diagnose.
- Die vorher bestätigten Fehlerursachen haben gezielte Nachweise. Ein absichtlich nicht erfüllter fachlicher Zustand schlägt weiterhin fehl. Infrastrukturabbrüche benennen betroffene Ressource und Phase und hinterlassen keine laufenden Testprozesse oder Testdatenbanken.
- Voraussetzungen, zuverlässige Ausführung und Fehlerdiagnose sind für lokale Läufe und CI dokumentiert. Rohbelege liegen im externen Run-Archiv. Nach A/Q-Bericht folgt STOP. V17 braucht sein eigenes GO.

## Gezielte Vorprüfung

Am 28.11.2026 bestand die Baseline der beiden Tooling-Dateien mit einem und zwei Workern. Der Watcher-Fall brauchte 9,5 bzw. 11,5 Sekunden. Nach der Eingrenzung der Standardbibliotheken auf ES5 benötigte derselbe Fall mit zwei gleichzeitig geprüften Dateien 8,1 Sekunden. Der frühere 15-Sekunden-Ausfall wurde in der Baseline nicht reproduziert. Bei einer Wiederholung kann der Test jetzt die letzten Compilerdiagnosen mit relativen Zeitpunkten ausgeben.

Format, Lint, E2E-Typen und **17/17 Tooling-Tests** sind grün. **65/65 Kalender-Mockfälle** bestanden mit zwei Chromium-Workern. Der gezielte V16-Realbrowserlauf bestand einschließlich Anmeldung **2/2**. Der separate Realbrowser-Ergebnisordner war vorhanden, das temporäre Laufverzeichnis wurde entfernt und im Ergebnisordner lag keine Auth-Datei. [Baseline](../../../../tobu-finance-support/agent-runs/TestInfra/evidence/tooling-baseline.json) · [Gezielte Ergebnisse](../../../../tobu-finance-support/agent-runs/TestInfra/evidence/targeted-final.json).

Für die Vollabnahme wird das Prozessprofil des lokalen Windows-Hosts mit 12 verfügbaren logischen CPUs und rund 15,8 GiB RAM eingegrenzt. Der Launcher bindet den eigenen Prozessbaum an vier logische CPUs und verifiziert die Vererbung mit einem Node-Kindprozess. Der separat laufende WSL/Docker-Dienst bleibt beim Host-Profil. Zwei Mock-Worker laufen gleichzeitig, die Dateien mit exklusiver MongoDB-Ressource bleiben seriell. Tests, Assertions und globale Zeitlimits gelten weiter.

## Abschluss

**Infrastruktur A-PASS und Q-PASS für das geprüfte Windows-Profil. V16 A-PASS und Q-PASS auf dem gemeinsamen Stand.** Zwei aufeinanderfolgende `npm run quality:full`-Läufe auf den gleichen Quellhashes endeten mit Exit 0. In beiden liefen 17/17 Prüfgruppen, darunter jeweils 184/184 Mockbrowser, 238/238 Integration, 47/47 Realbrowser sowie Lifecycle, Paketierung und Artefaktprüfung. Beide Maschinenberichte bestätigen vier verfügbare CPUs im Node-Prozess und zwei Mock-Worker. Die Validierung des absichtlich ungültigen Watcher-Fixtures und seines fehlenden Emits blieb Teil beider Läufe.

| Lauf | Zeit am 28.11.2026 (UTC) | Nachweis |
| --- | --- | --- |
| 1 | 12:51:34–14:32:37 | [Maschinenbericht](../../../../tobu-finance-support/agent-runs/TestInfra/evidence/full-parallel-1.json) |
| 2 | 14:32:40–15:56:41 | [Maschinenbericht](../../../../tobu-finance-support/agent-runs/TestInfra/evidence/full-parallel-2.json) |

Geprüfter HEAD war `60c6d7a23042b8b677fb65c26729ae230f51005c` mit ausstehenden Infrastrukturdateien. Alle vor dem Lauf erfassten Dateihashes waren bei der Abschlussprüfung identisch. Danach wurden nur die beiden Run-Berichte ergänzt. Nach dem Ende beider Läufe waren deren temporäre Realbrowser-Verzeichnisse entfernt, die Ergebnisordner enthielten keine Auth-Dateien und es liefen keine neu erzeugten Testcontainer der erfassten Gruppen weiter. Die Arbeitsabläufe und Verzeichnisse sind in [Entwicklung](../../development.md) dokumentiert.

Die genaue Ursache der früheren Kalender-Timeouts und des einzelnen Netzwerkwechsels bleibt offen. Linux-CI wurde für den lokalen Stand nicht ausgeführt. Der Nachweis gilt für das gemessene Lastprofil. [Quellbindung](../../../../tobu-finance-support/agent-runs/TestInfra/evidence/source-quality.json) · [Reproduzierbares Profil](../../../../tobu-finance-support/agent-runs/TestInfra/evidence/windows-four-cpu-profile.py) · [Nachweismanifest](../../../../tobu-finance-support/agent-runs/TestInfra/MANIFEST.json).

**STOP.** V17 wurde nicht begonnen.
