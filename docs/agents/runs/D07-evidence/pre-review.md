# D07 – unabhängiger Vorabreview

Branch `feature/recurrences_2`, HEAD `e456a2488c7cb2c9ca9c05c1ccfb78662ab72be2`, dirty. Read-only Review der uncommittierten D07-Dateien gegen Originalplan 01 §D07/DEC-0036/DEC-0048, geteilte Contracts sowie P04-/Event-Schnittstellen. Reviewer hat keine Tests oder Änderungen vorgenommen. **Kein Vorab-PASS.**

| ID / Priorität | Fundstelle | Finding | Erforderliche Korrektur / Probe |
| --- | --- | --- | --- |
| F1 / P1 | `apps/api/src/services/recurrence-ensure.ts`, Parent-Konstruktion | Kopiert `config.notes` in Transaction. DEC-0036 / STOP-8 verbietet automatische Übertragung; Notiz bleibt nur im Revisionssnapshot. | Entfernen; Integrationstest belegt fehlende Parent-Notiz. |
| F2 / P1 | `existingOutcome` | Prüft Parent nur anhand ID/Account/Nicht-Split. Keine vollständige Slot-/SourceRevision-/Provenienz-/currentAssignment-Beziehung; Assignment ohne Occurrence wird als `existing` ausgegeben. | Alle Gegenbezüge prüfen; gültige Tombstone-Revisionen zulassen; korrupte Zustände ohne Reparatur `blocked` ausgeben. |
| F3 / P1 | Existing-/No-op-/Reconciliationpfade | Umgehen frische Caller-/Member-/Userprüfung. Nach HTTP-Auth kann ein inzwischen unautorisierter Aufrufer existierende Ergebnisse auslesen. | Autorität und Zustandslesung gemeinsam im passenden Snapshot prüfen; Entzug nach HTTP-Auth durch echte ReplicaSet-/HTTP-Probe abdecken. |
| F4 / P1 | Pro-Root-Loop und Catch | Fehler in einem späteren Root verwirft die ganze HTTP-Antwort, obwohl frühere Roots bereits einzeln committet sind. | Pro-Root atomar bleiben, frühere Resultate und konkreten Fehler über den Shared-Responsevertrag ausdrücken; Zwei-Root-Teilfehler probe. |
| F5 / P2 | Activity-Command | Keine gemeinsame trusted Batch-ID für mehrere Events desselben Ensure-Laufs. DEC-0048 fordert Gruppierung ohne zusätzliches Summen-Event. | Eine retryfeste account-/monthgebundene `activityBatch`-Capability für die generierten Events verwenden und prüfen. |
| F6 / Q-Pflicht | Integrationstests | Fehlend: P04-/Membership-/Root-/Revision-Races, Ensure-vs-Skip/Release, vorhandene Booked/ManualLinked/Released/korrupte Slots, Mehrroot-Teilfehler und echter Prozesscrash. Throw-Hook beweist nur Mongo-Rollback. | Isolierte reale HTTP-/ReplicaSet-Proben ergänzen; Prozesscrash zwischen Domain- und Eventwrite nachweisen. |

Der Reviewer bewertet diese sechs Punkte als vollständige Pflichtliste für den Vorabreview. Accountweite Gesamttransaktion ist nicht erforderlich; unabhängige Root-Transaktionen mit ehrlichen Teilergebnissen sind vertragsgemäß. Die erfolgreiche Commit-Reply-Loss-Probe ist ein aktueller positiver Beleg, aber ersetzt die übrigen Races nicht.
