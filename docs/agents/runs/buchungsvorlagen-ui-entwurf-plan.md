# Buchungsvorlagen – Plan für die UI-Entwürfe

Ziel ist eine Freigabevorlage für die visuell oder funktional deutlich veränderten Oberflächen. Der Entwurf baut auf den manuellen Findings, den beiden ursprünglichen Bildvorlagen und dem [PrimeNG-Inventar](../buchungsvorlagen-primeng-inventar.md) auf. Er verwendet Beispieldaten.

1. **Orientierung und Liste.** Konto-Navigation und Buchungsuntertabs stabil halten. Vorlagenliste mit wählbarer Zeile, optionalem Detailbereich, eindeutigen Status-Tags und einem Menü pro Zeile zeigen. Für kleine Bildschirme einen fokussierten Detailmodus darstellen.
2. **Formular und Terminaktionen.** Formularraster, Feldzustände und lesbare Terminvorschau entwerfen. Einen echten offenen Termin von einer virtuellen Vorschau unterscheiden. Modale Bestätigung am Beispiel Aussetzen zeigen und die Liste nach einer Aktion konsistent denken.
3. **Verlauf, Versionen, Zuordnung und Aktivitäten.** Für jeden Ablauf die wichtigsten Informationen und die naheliegende Aktion zuerst zeigen. Versionen auswählbar machen, Änderungen sichtbar vergleichen, die Buchungssuche direkt vom passenden Termin erreichbar machen und die Aktivitätsvorschau kompakt gestalten. Die Zeitzonenauswahl und die Trennung von Eingabe und Liste im Wizard als ergänzende Ansicht zeigen.
4. **Entwurf prüfen und vorlegen.** Helles und dunkles Theme, Desktop und Mobil sowie exemplarische Tastaturabläufe prüfen. Die Ansichten in einer eigenständigen HTML-Datei neben dem Repository unter `tobu-finance-support/agent-runs/buchungsvorlagen-ui-entwurf/evidence/` ablegen. Grundlegende Gestaltungsentscheidungen vor Änderungen an der App freigeben lassen.

Die vorgeschlagenen Bedienelemente entsprechen den Kandidaten aus dem PrimeNG-Inventar. Der Entwurf verwendet keine App-Daten und benötigt keinen Server. Ausstehende Fachentscheidungen, etwa das Ändern bereits erzeugter Buchungen beim Vorlagen-Edit, bleiben bis zu einer eigenen Freigabe offen.

## Ansichten zur Freigabe

[Klickbarer Entwurf](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-ui-entwurf/evidence/buchungsvorlagen-ui-entwurf.html) · [Desktop](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-ui-entwurf/evidence/buchungsvorlagen-ui-entwurf-desktop.png) · [Mobil im dunklen Theme](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-ui-entwurf/evidence/buchungsvorlagen-ui-entwurf-mobil.png)

Chromium prüfte die sieben Ansichten, Escape im Bestätigungsdialog, Versionswechsel, Auswahl im Zuordnungsablauf, Hinzufügen im Wizard, Theme-Wechsel und den Wechsel zwischen Detail und Liste bei 390 Pixel Breite. Die fachlichen Tests der App waren kein Bestandteil dieser Entwurfsprüfung.

## Überarbeitung nach der ersten Durchsicht

Die Aktivitätsvorschau bleibt in ihrer bisherigen Anordnung über die ganze Breite der Kontoübersicht. Für die spätere App-Umsetzung bleibt die vorhandene horizontale PrimeNG-Timeline bestehen. Im Entwurf werden die Abstände und die Positionen von Zeitpunkt, Auslöser, Ereignis und Link angepasst. Die Vorlagenliste zeigt nächsten Termin und letzte Ausführung je Zeile. Felder, Beträge, Status und Aktionen werden über die Entwurfsansichten hinweg auf gemeinsame Spalten und ausgerichtete Zeilen geprüft. Die Detailübersicht ergänzt die Stammdaten der Vorlage.

[Überarbeitete Aktivitätsvorschau](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-ui-entwurf/evidence/buchungsvorlagen-ui-entwurf-aktivitaet.png) · [Überarbeitetes Formular](../../../../tobu-finance-support/agent-runs/buchungsvorlagen-ui-entwurf/evidence/buchungsvorlagen-ui-entwurf-formular.png)
