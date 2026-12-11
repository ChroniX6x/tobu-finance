# Ablage der Run-Nachweise

Kurze Run-Berichte, Status, Prüfumfang und Abnahme bleiben hier in `docs/agents/runs`. Große oder rohe Ausgaben werden außerhalb des App-Repositories aufbewahrt:

```text
../tobu-finance-support/agent-runs/<RUN>/evidence/
```

Das Archiv liegt eine Ebene über `tobu-finance` und sortiert Dateien nach Run, zum Beispiel `agent-runs/P02/evidence/`. Seine `MANIFEST.json` bindet jede archivierte Datei per SHA-256 an den lokalen Arbeitsbaum zum Aufnahmezeitpunkt. Die frühere Ablage `docs/agents/runs/<RUN>-evidence/` wurde dorthin ausgelagert.

## Was wohin gehört

- Im Repo: Produktcode, Tests, produktive App-Bilder, normative Spezifikationen, kurze Run-Berichte und deren fachliche Schlussfolgerungen.
- Im lokalen Archiv: Run-Screenshots, Rohlogs und detaillierte Evidence-Dateien, die für spätere Reviews nützlich bleiben, aber nicht zum App-Quellstand gehören.

Run-Berichte verlinken die archivierten Dateien über relative Pfade zum Geschwisterordner. Diese Links funktionieren nur auf Rechnern, auf denen das Archiv am dokumentierten Ort vorhanden ist. Bei fehlendem Archiv sind dessen Rohbelege nicht verfügbar; PASS darf nur aus den verbleibenden, explizit vorhandenen Berichten und Nachweisen abgeleitet werden. Keine fehlenden Dateien aus unbestätigten historischen Kopien rekonstruieren.

## Pflichtablauf pro zukünftigem Run

1. Im Repository den kurzen Bericht `docs/agents/runs/<RUN>.md` anlegen oder aktualisieren. Vor Prüfungen Branch, HEAD und Dirty-Status festhalten.
2. Für Rohbelege den Ordner `../tobu-finance-support/agent-runs/<RUN>/evidence/` verwenden. Den Run-Unterordner vor dem ersten teuren Gate anlegen. Keine Evidence-Ausgabe in `docs/agents/runs` erzeugen; falls ein bestehender Testrunner dort schreibt, die Ergebnisdateien nach der Prüfung in den externen Evidence-Ordner übernehmen und nicht stagen. Repo-weite Ignore-Regel verhindert versehentliches Tracking, ersetzt aber nicht das Archivieren.
3. Pro tatsächlicher Prüfung den exakten Befehl, Start-/Endzeit, Exitcode und das Ergebnis im Run-Bericht oder der Run-`MANIFEST.json` dokumentieren. Rohlogs/Screenshots unverändert übernehmen, sofern sie keine Secrets enthalten; sensible Werte vor Archivierung redigieren und dann den SHA-256 des archivierten Inhalts erfassen. Keine Zugangsdaten, `.env`-Dateien, Tokens, Cookies oder Browser-Authzustände archivieren.
4. Zum Run-Abschluss die `MANIFEST.json` im Ordner `../tobu-finance-support/agent-runs/<RUN>/` erstellen/aktualisieren. Sie muss mindestens Run-ID, Branch, geprüften HEAD, Dirty-Status und betroffene Änderungsbindung, Erstellungszeit in UTC, Checks mit Befehl/Ergebnis sowie für jede archivierte Datei relativen Pfad, Bytegröße und SHA-256 aufführen. Bei absichtlich unvollständigem/unterbrochenem Run den Status und offene Prüfungen ausdrücklich nennen; kein PASS eintragen.
5. Im Git-Repository nur Run-Bericht, knappe fachliche Schlussfolgerung und relative Links/Archivhinweis halten. Vor einem Commit `git status` und `git diff --cached --name-only` prüfen; Evidence-Dateien dürfen nicht im Index stehen. Den Bericht und seine Links auf vorhandene lokale Archivziele prüfen. Der externe Archivordner ist nicht automatisch synchronisiert oder versioniert; fehlt er, als fehlenden Nachweis melden statt ihn stillschweigend zu ersetzen.

Kann die Umgebung nicht in das Geschwisterarchiv schreiben, nur einen ausdrücklich verfügbaren dauerhaften CI-Artefaktspeicher verwenden. Gibt es keinen solchen Speicher, Evidence-Erfassung als `BLOCKED` dokumentieren, Prüfergebnisse soweit sicher möglich erhalten und den Nutzer informieren; keinen temporären Workspace-Ordner als dauerhaftes Archiv ausgeben und kein Q-PASS behaupten.

Für historische Evidence, die bereits in Git lag, dieselbe Ablage beibehalten: vollständige Kopie samt Hashmanifest extern sichern, alle Reportlinks aktualisieren und erst nach erfolgreicher Integritäts-/Linkprüfung aus dem Repo entfernen. Das Löschen ist erst mit einem späteren Commit aus der Git-Historie entfernt; bis dahin Änderungen uncommittet/staged offen ausweisen.
