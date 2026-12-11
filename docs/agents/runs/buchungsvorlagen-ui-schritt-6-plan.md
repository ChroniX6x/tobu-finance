# Buchungsvorlagen – Schritt 6: Vorlage löschen und Version verwerfen

Ausgangspunkt ist Schritt 5 auf `16c6111`. Die beiden Dialoge für endgültiges Löschen und Versionsverwerfen verwenden derzeit native Dialoge. Schritt 6 übernimmt sie ins vorhandene PrimeNG-Theme. Der Nutzer hat Schritt 6 freigegeben. [Run-Bericht zu Schritt 5](buchungsvorlagen-ui-schritt-5.md) · [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md)

## Vorgehen

1. **Vorlage löschen.** Die Vorschau zeigt weiterhin, welche offenen Buchungen, Teilbuchungen und ausgesetzten Termine betroffen sind. Die exakte Namensbestätigung bleibt Pflicht. Bei geschützten Vorlagen bleiben der Sperrgrund und der Einstieg in die Deaktivierung sichtbar.
2. **Version verwerfen.** Vorschau, Bestätigung betroffener offener Buchungen und die gegebenenfalls erforderliche Entscheidung für den aktuellen Monat übernehmen. Nach Erfolg bleibt nachvollziehbar, welche frühere Version wieder gilt.
3. **Beide Dialoge im vorhandenen Theme umsetzen.** PrimeNG `Dialog`, `InputText`, `Checkbox`, `RadioButton`, `Message` und `Button` passend einsetzen. Abbruch, Fokus und Escape auch während Lade- und Schreibvorgängen prüfen. Nach einem Konflikt die aktualisierte Vorschau anzeigen und die bestehende erneute Bestätigung beibehalten. Die Wiederherstellung nach einer verlorenen Antwort nutzt die vorhandene Prüflogik und Befehlskennung.

Der Schritt umfasst die beiden Dialoge und ihre Einstiegspunkte im Vorlagendetail. API und Schreibregeln bleiben unverändert. Die Abfrage beim Verlassen ungespeicherter Formulare und die Dialoge für verknüpfte Buchungen bleiben eigene Aufgaben.

## Dateien und gezielte Prüfung

| Dateien | Aufgabe |
| --- | --- |
| `apps/web/src/app/accounts/recurrences/recurrence-delete.component.html` und `.ts`, `recurrence-discard.component.html` und `.ts` | Native Dialoge durch PrimeNG ersetzen und die bestehenden Zustände und Bestätigungen übernehmen. |
| `apps/web/src/app/accounts/recurrences/recurrence-detail.component.html` und `.ts`, bei Bedarf | Fokus zurückgeben und den Wechsel vom gesperrten Löschdialog zur Deaktivierungsbestätigung prüfen. |
| `apps/web/tests/e2e/recurrence-v23-delete.real.spec.ts` und `recurrence-v24-discard.real.spec.ts` | Abbruch, bestätigtes Schreiben, Konflikt, verlorene Antwort und den sichtbaren Zustand nach Abschluss am isolierten lokalen Stack prüfen. |

Desktop und Mobil im hellen und dunklen Theme prüfen. Vor dem Browserlauf die Testselektoren, Dialogrollen und Schließbedingungen mit dem installierten PrimeNG abgleichen. Nur betroffene Prüfungen ausführen und unabhängig reviewen lassen. Der offene V13-Nachweis und V16 bleiben für das abschließende Vollgate vorgemerkt.
