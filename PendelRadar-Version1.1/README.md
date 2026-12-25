# PendelRadar
**Deine Verbindung: Nauheim Bahnhof (bei Groß-Gerau) ↔ Darmstadt Schloss**

Eine deutschsprachige, private, installierbare Web-App (PWA) mit einem zeitgesteuerten Cloudflare-Worker, offizieller RMV-Fahrplanauskunft, optionalem Transitous-Ersatz und DB-Timetables-Ersatz für den Zugabschnitt, Web Push und Scriptable-Widgets. Kein Mac, Xcode oder Apple-Entwicklerkonto erforderlich. Der Laptop muss nach dem Cloud-Deployment nicht eingeschaltet bleiben.

## Wichtig: Was ist fertig und was fehlt?

Der vollständige Quellcode, die Installationsdateien, die Widget-Layouts, die Push-Verschlüsselung und der Server sind vorhanden. Diese ZIP-Datei ist noch keine im Internet veröffentlichte App. Für echte Verkehrsdaten und automatische Verkehrsmeldungen benötigst du Zugangsdaten zu RMV und/oder DB Timetables oder die abgestimmte Transitous-Aktivierung sowie deinen eigenen Cloudflare-Account. Manuelle Push-Tests sind unabhängig davon möglich. Es sind keine Testschlüssel oder echten privaten Zugangsdaten enthalten. Bitte veröffentliche keine Secrets.

Der Datenadapter nutzt `https://www.rmv.de/hapi/location.name` und `https://www.rmv.de/hapi/trip` mit `rtMode=INFOS`. Damit wird der Sollfahrplan gesucht und die vom Anbieter bereitgestellten Echtzeitinformationen ergänzt. Es werden bis zu sechs Routenvorschläge pro Richtung abgefragt; die gelieferten Linien, Zeiten, Umstiege und Meldungen werden angezeigt. Der offizielle API-Zugang ist zum Zeitpunkt der Erstellung noch nicht freigeschaltet, daher ist die genaue RMV-Antwort für diese beiden Haltestellen noch nicht live verifiziert. Falls der Anbieter sein Schema oder seinen Endpunkt ändert, muss der Adapter angepasst werden.

**Keine Vollständigkeitsgarantie:** Eine Routensuche enthält möglicherweise nicht alle netzweiten Störungen und nicht alle ausgefallenen Fahrten. Ausfälle werden nur bei expliziten Daten/Meldungen als solche erkannt; ein fehlender Zug wird nicht als Ausfall behauptet. Nicht gelieferte Echtzeitwerte werden als fehlend gekennzeichnet. Die App verlinkt auf die offiziellen RMV-Verkehrsmeldungen. Die Verbindungen können Bus, Zug, Straßenbahn und Fußwege enthalten. Die dargestellte Verspätung pro Verbindung ist die größte gemeldete Verspätung eines ÖPNV-Teilabschnitts, nicht zwingend die Verspätung am endgültigen Ziel. Fünf-Minuten-Stufen dienen der Vermeidung wiederholter Push-Meldungen. Zeitfenster bestimmen, wann geprüft und versendet wird; es werden die jeweils nächsten gemeldeten Verbindungen betrachtet, nicht ausschließlich Fahrten mit Abfahrt innerhalb des Fensters. Auf dem iPhone legt iOS den tatsächlichen Widget-Aktualisierungszeitpunkt und die Zustellung von Mitteilungen fest.

## Transitous-Update (kostenlos, ohne API-Key)

**Bestehende Cloudflare-Installation:** `PendelRadar-Transitous-Update.zip` in den bestehenden Projektordner entpacken und enthaltene Dateien ersetzen. Die persönliche `wrangler.jsonc`, D1-Datenbank, Secrets und alle Einstellungen bleiben unverändert. `npm test` und `npm run deploy` ausführen. Scriptable-Skript aus `widgets/PendelRadar.js` oder unter `/PendelRadar.scriptable.js` im eigenen Worker aktualisieren. Die bestehenden Parameter und der im Schlüsselbund hinterlegte App-Code bleiben erhalten.

**Transitous ist zunächst vollständig deaktiviert.** Die kostenlose [API](https://transitous.org/api/) erfordert öffentlichen Open-Source-Code, nichtkommerzielle Nutzung, Quellenangabe, eine Kontaktmöglichkeit im User-Agent und vorherige Abstimmung automatisierter Abfragen. RMV/DB und der Push-Test bleiben unabhängig davon nutzbar.

### Veröffentlichung ohne Secrets

1. Kostenloses GitHub-Konto verwenden oder erstellen. Auf [github.com/new](https://github.com/new) ein öffentliches Repository namens `PendelRadar` anlegen. Keine zusätzliche README oder Lizenz generieren, wenn die Dateien aus dem Paket hochgeladen werden.
2. **Nur** den Inhalt aus `PendelRadar-GitHub-Quellcode.zip` verwenden. Das ist ein getrenntes, bereinigtes Paket mit MIT-Lizenz, Quellen und einer Konfigurationsvorlage. Die entpackten Dateien im Repository über „Add file → Upload files“ hinzufügen. Nicht die ZIP selbst hochladen.
3. Vor dem Commit die sichtbare Dateiliste prüfen. Keine echten `wrangler.jsonc`, Datenbank-IDs, `.dev.vars`, `.env`, Zugangscodes, VAPID-Schlüssel, RMV-/DB-Schlüssel, Push-Abonnements, Verkehrsdaten-Dateien, private Telefonnummern/E-Mail-Adressen oder lokale Datenbanken veröffentlichen. Die Beispielkonfiguration heißt `wrangler.jsonc.example`. Bei einer Neuinstallation davon lokal eine Kopie namens `wrangler.jsonc` anlegen (unter Windows: `copy wrangler.jsonc.example wrangler.jsonc`, unter Linux: `cp wrangler.jsonc.example wrangler.jsonc`). Die echte Datei bleibt privat.
4. Über [Transitous API / Kontakt](https://transitous.org/api/) in den verlinkten Matrix-Channel gehen und die automatisierte Nutzung abstimmen. Beispielnachricht auf Englisch:

> Hello! I am working on PendelRadar, a non-commercial open-source commuter PWA for Nauheim Bahnhof ↔ Darmstadt Schloss, Germany. Source: [public GitHub repository URL]. We would like to use the /api/v5/plan endpoint as an alternative to RMV. One personal installation, two fixed directions, 5-minute per-direction cache, at most about 576 route requests/day under steady continuous use, usually substantially fewer (scheduled personal commute windows and occasional app/widget refreshes). Concurrent requests may occasionally exceed this estimate. We will provide a descriptive User-Agent with contact information and visible data-source attribution. Is this use acceptable, or would you recommend a more efficient endpoint or stricter request limits? We will leave automated requests disabled until we hear back.

Falls die Betreiber andere Grenzen oder Endpunkte vorgeben, den Code vor Aktivierung entsprechend anpassen.

5. **Erst nach positiver Abstimmung** und öffentlicher Quellcode-Veröffentlichung die zwei Cloudflare-Secrets setzen:

```sh
npx wrangler secret put TRANSITOUS_CONTACT
npx wrangler secret put TRANSITOUS_AUTOMATION_APPROVED
```

Beim ersten Befehl eine erreichbare Kontaktadresse im Format `mailto:deine-adresse@example.com` oder die öffentliche Projekt-URL mit Kontaktmöglichkeit eingeben. Beim zweiten Befehl genau `yes`. Diese Werte sind keine Transitous-API-Keys; das zweite Secret ist deine bewusste Aktivierung. Zum Deaktivieren `npx wrangler secret delete TRANSITOUS_AUTOMATION_APPROVED`. Ohne beide Werte wird kein Transitous-Request (auch nicht durch Cron, App oder Widget) gesendet.

### Datenqualität und Grenzen

* Priorität: RMV → Transitous → DB (nur Zugabschnitt). Transitous nutzt die Koordinaten der beiden Haltestellen. Bei fehlender RMV-Auswahl sind diese fest hinterlegt; bei einer anderen Strecke wird Transitous nicht verwendet.
* Es werden nur regionale Zug-, S-Bahn-, Bus-, U-Bahn- und Tramverbindungen bis zwei Stunden (inklusive Fußwegen) angezeigt; Mitfahrgelegenheiten, Fernverkehr und lange Umwege blendet der Adapter aus. Das kann in Ausnahmefällen auch eine echte Ersatzverbindung ausblenden. Eine leere Ergebnisliste ist **kein** Nachweis für Ausfälle.
* Soll/Ist werden nach Europa/Berlin umgerechnet. Nur wenn die API Echtzeit explizit bestätigt, wird eine Verspätung berechnet. Explizit gemeldete Ausfälle und Gleisänderungen werden übernommen. Ausgefallene Fahrten, die der Planer nicht mehr ausgibt, und allgemeine Störungstexte sind nicht zuverlässig abgedeckt. Deshalb sind keine allgemeinen Transitous-Störungstexte implementiert; 0 Hinweise bedeutet nicht störungsfreier Betrieb.
* Die von den beiden Testabfragen gelieferten echten Daten wurden offline erfolgreich verarbeitet. Verspätungen und Ausfälle wurden zusätzlich mit synthetischen Testfällen geprüft; deren Live-Übertragung wurde noch nicht bestätigt.
* Fünf Minuten Cache je Richtung auch für Cron und Fehler-Cooldown. Keine automatische Nutzung vor Abstimmung. Quellen: [Transitous](https://transitous.org/sources/), [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright).

## DB-Update: Nutzung schon ohne RMV-Schlüssel

**Bestehende Installation:** Entpacke `PendelRadar-DB-Update.zip` direkt in den Projektordner, in dem deine `wrangler.jsonc` liegt. Ersetze nur die enthaltenen Dateien. Deine persönliche Datenbank-ID, `compatibility_flags`, App-Codes, Push-Schlüssel und Cloudflare-Secrets bleiben erhalten. Keine neue Datenbank erstellen und keine neuen VAPID-Schlüssel generieren.

### DB Timetables aktivieren

1. Im [DB API Marketplace](https://developers.deutschebahn.com/db-api-marketplace/apis/marketplace) anmelden. Eine Anwendung „PendelRadar“ anlegen und den **kostenlosen Timetables-Plan** abonnieren. Client-ID und Client-Secret sicher speichern. Der Adapter nutzt die Timetables-v1-Schnittstelle, nicht die kommende OpenBoards-API. Zugangsdaten einer anderen API reichen dafür nicht automatisch aus.
2. Im bestehenden Projektordner optional die Tests ausführen, anschließend veröffentlichen:

```sh
npm test
npm run deploy
```

3. Die beiden Werte einzeln als Cloudflare-Secrets hinterlegen (nicht in den Chat oder Quellcode kopieren):

```sh
npx wrangler secret put DB_CLIENT_ID
npx wrangler secret put DB_API_KEY
```

Erster Befehl: DB-Client-ID. Zweiter Befehl: DB-Client-Secret/Api-Key. Jeweils nur den Wert eingeben.

4. PendelRadar auf dem iPhone schließen und online neu öffnen. Unter Einstellungen steht bei DB Timetables „Zugangsdaten hinterlegt“. Im Tab Fahrten beide Richtungen prüfen. Die DB-Haltestellen sind bereits fest hinterlegt: Nauheim Bahnhof (EVA 8004210), Darmstadt Hbf (EVA 8000068). Keine RMV-Haltestellensuche nötig.
5. Die bekannten Push-Zeitfenster beliebig einstellen und speichern. Die Push-Registrierung bleibt bestehen. Für DB-Widgets den aktualisierten Widget-Quellcode im bestehenden Scriptable-Skript einsetzen: Widget-Skript in deinem eigenen Worker unter `/PendelRadar.scriptable.js`. Alle neun Parameter inklusive Auto funktionieren weiterhin.
6. Wenn der RMV-Schlüssel eintrifft: `npx wrangler secret put RMV_ACCESS_ID` und in der App die RMV-Haltestellen Nauheim Bahnhof und Darmstadt Schloss auswählen und speichern. Bei erfolgreicher RMV-Abfrage hat RMV Vorrang. Bei Fehlern oder fehlendem Schlüssel dient zuerst abgestimmtes Transitous und danach DB als Ausweichquelle.

### Datenumfang und Grenzen

- DB zeigt maximal sechs direkte Bahnverbindungen Nauheim Bahnhof ↔ Darmstadt Hbf innerhalb ca. der nächsten drei Stunden. Es wird **kein Anschluss bis Darmstadt Schloss erfunden**. Das DB-Label und eine Warnung in der App kennzeichnen den Zugabschnitt. Bei anderen in RMV ausgewählten Strecken wird kein unpassender DB-Ersatz angezeigt.
- Der Adapter kombiniert stündliche Plan-Fahrpläne (`plan`) und die vollständige Änderungsansicht (`fchg`) beider Bahnhöfe. Abfahrten und Ankünfte werden anhand der Fahrt-ID aus den Daten zugeordnet; wenn keine Ankunftsdaten vorliegen, bleiben Ankunftszeit und -verspätung unbekannt. Explizite Ausfallkennungen und bekannte Gleisänderungen werden übernommen. Unbekannte Echtzeitwerte bleiben als solche markiert. Nicht gelieferte Fahrten sind kein Ausfallbeleg. Bei DB-Hinweisen werden verfügbare Texte und einige bekannte Gründe übernommen, andere Codes entsprechend gekennzeichnet.
- Die DB-Abrufe sind separat vom RMV-Cache. Beide Richtungen nutzen denselben kurzen DB-Cache (zwei Minuten); stündliche Planwerte werden für bis zu eine Stunde zwischengespeichert, neue Stunden nachgeladen, ältere Abschnitte ersetzt. DB-Liveänderungen werden je Snapshot einmal pro Bahnhof abgefragt. Hintergrund-Pushes folgen denselben eingestellten Wochentagen/Zeiten und werden nicht aus alten Daten ausgelöst. Die Vormerkung der Datenquelle ist im Push-Text sichtbar.
- Die DB-Timetables-API soll künftig durch OpenBoards ersetzt werden. Vor endgültiger Abschaltung ist ein Adapterwechsel nötig.
- Automatisierte Tests verwenden künstliche DB-XML- und RMV-Antworten. Echte DB-Zugangsdaten, konkrete RB75-Abdeckung, Zeitumstellungen in den DB-Zeitstempeln (lokale Stunden können beim Wechsel mehrdeutig sein), vollständige Meldungsabdeckung und Cloudflare-Laufzeitgrenzen müssen im Livebetrieb geprüft werden. Keine Zusage für vollständige oder minutengenaue Daten.
- Datenquelle: Deutsche Bahn AG / DB API Marketplace, CC BY 4.0, bearbeitet. Beachte die konkreten Bedingungen des abonnierten Produkts. Quellen: [DB Marketplace – Einstieg](https://developers.deutschebahn.com/db-api-marketplace/apis/start), [Timetables](https://developers.deutschebahn.com/db-api-marketplace/apis/product/timetables), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## 1. Vorbereitungen

1. ZIP auf deinem Windows- oder Linux-Laptop entpacken.
2. [Node.js](https://nodejs.org/) Version 22 oder neuer (LTS empfohlen) installieren. Unter Windows öffne danach PowerShell; unter Linux ein Terminal. Node und npm müssen im PATH sein. Mit `node -v` und `npm -v` prüfen.
3. Im Terminal in den entpackten Ordner `PendelRadar` wechseln. Beispiel Windows: `cd "$HOME\Downloads\PendelRadar"` (Pfad ggf. anpassen). Linux: `cd ~/Downloads/PendelRadar`.
4. Abhängigkeiten installieren:

```sh
npm ci
npm test
```

Der zweite Befehl überprüft Parser, Zeitfenster, Filter, Backend und Verschlüsselung mit künstlichen Testantworten. Beim Integrationstest kann Node 22 einen Hinweis zur experimentellen SQLite-API anzeigen; das ist kein Fehler.

## 2. RMV-Schlüssel beantragen

- Öffne [RMV Open Data](https://opendata.rmv.de/) bzw. [Service für Entwickler](https://www.rmv.de/c/de/fahrplan/fahrplaene/service-fuer-entwickler).
- Beantrage deinen persönlichen API-Schlüssel für eine private Pendler-App. Beschreibe ausdrücklich die automatische Einzelabfrage alle fünf Minuten in eigenen Zeitfenstern, die Anzeige in Scriptable-Widgets und Web-Push-Mitteilungen. Lass dir bestätigen, dass dein konkreter Nutzungszweck nach den Nutzungsbedingungen zulässig ist, bevor du den automatischen Abruf einschaltest.
- Beachte die [RMV-Nutzungsbedingungen](https://www.rmv.de/s/de/rmv-open-data/nutzungsbedingung). Die RMV-API ist unter diesen Bedingungen kostenlos. Die veröffentlichten Grenzen betragen 600 Einzelabfragen pro Stunde und 5.000 pro Tag. Der Schlüssel bleibt ausschließlich auf deinem eigenen Worker.
- Der RMV fordert eine Quellenkennzeichnung mit Logo sowie ggf. die Anzeige der gelieferten RMV-Deep-Links und Testzugang nach Absprache. Bitte lass dir das zulässige offizielle RMV-Logo geben und speichere es als **`public/rmv-logo.png`**. Dieses wird auf der Web-App und im Scriptable-Widget (wenn beim Einrichten vorhanden und die Widget-Größe es erlaubt) angezeigt. Das offizielle Logo ist nicht im ZIP enthalten. Falls RMV eine andere Art der Kennzeichnung vorgibt, passe sie gemäß der Lizenz an.
- Keine API-Schlüssel in die Web-App, das Wiki, GitHub oder Widget einfügen. Der Widget-Zugriffscode ist etwas anderes!

## 3. Kostenloses Hosting auf Cloudflare Workers

Erstelle einen kostenlosen Account bei [Cloudflare](https://dash.cloudflare.com/sign-up). Bleibe auf dem **Workers Free**-Tarif. Eine eigene Domain ist nicht notwendig; du bekommst eine HTTPS-Adresse mit `.workers.dev`. Die folgenden Befehle verwendest du im entpackten Projektordner.

### A. Datenbank

```sh
npx wrangler login
npx wrangler d1 create pendelradar
```

Beim ersten Befehl öffnet sich ein Browser zur Anmeldung. Nach dem zweiten Befehl wird eine Datenbank-ID (UUID) ausgegeben. Öffne `wrangler.jsonc` in einem Texteditor und ersetze nur `HIER-DATENBANK-ID-EINTRAGEN` durch diese ID. Falls Wrangler die Datei bereits automatisch aktualisiert hat, prüfe, ob die Bindung weiterhin `DB` heißt. Speichere sie.

```sh
npm run db:remote
```

Dies erstellt Tabellen für Einstellungen, den letzten Abruf, Push-Abonnements und Duplikatvermeidung. Wenn eine Rückfrage erscheint, bestätige die Erstellung in deiner neuen Datenbank.

### B. Schlüssel erzeugen und ersten Worker bereitstellen

```sh
npm run keys
npm run deploy
```

Notiere die drei generierten Werte **sicher und privat**: ACCESS_TOKEN, VAPID_PUBLIC_KEY und VAPID_PRIVATE_KEY. Sie gehören nicht in die Konfigurationsdatei oder ins Git-Repository. Nutze einen Passwortmanager. Nicht bei jeder Bereitstellung neu generieren, sonst müssen sich Widgets und Push-Abonnements neu anmelden.

Nach dem Deploy erhältst du die persönliche HTTPS-Adresse. Falls Wrangler dich vorher auffordert, erst eine `workers.dev`-Subdomain einzurichten, folge der kostenlosen Einrichtung im Dashboard und wiederhole den Deploy. Die öffentlich erreichbaren Assets enthalten keine Schlüssel; vor dem Hinterlegen der Secrets verweigern alle API-Endpunkte den Zugriff.

### C. Secrets hinterlegen

Führe jeden Befehl einzeln aus. Wrangler fragt interaktiv nach dem Wert.

```sh
npx wrangler secret put ACCESS_TOKEN
npx wrangler secret put RMV_ACCESS_ID
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put VAPID_SUBJECT
```

- ACCESS_TOKEN: der von `npm run keys` generierte persönliche App-Code
- RMV_ACCESS_ID: der von RMV erhaltene Schlüssel
- VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY: generierte Push-Schlüssel
- VAPID_SUBJECT: deine Kontaktadresse im Format `mailto:deine-adresse@example.com` (durch deine Adresse ersetzen)

Die Werte werden nicht im Frontend ausgeliefert; nur der öffentliche VAPID-Schlüssel wird für das Push-Abonnement benötigt. Die Worker-API verlangt einen Bearer-Token. Die App merkt sich deshalb deinen privaten App-Code auf dem jeweiligen Gerät lokal, Scriptable speichert ihn im Schlüsselbund. Teile die URL und den Code nicht mit Fremden.

### D. Inbetriebnahme

1. HTTPS-Adresse auf dem Laptop oder iPhone öffnen.
2. Mit ACCESS_TOKEN anmelden.
3. Unter Einstellungen zuerst nach **Nauheim Bahnhof** suchen und den Eintrag bei Groß-Gerau auswählen (nicht Raunheim oder ein anderes Nauheim). Dann **Darmstadt Schloss** suchen und den richtigen Haltestelleneintrag auswählen. Speichern.
4. Zum Tab Fahrten wechseln und Hin- und Rückrichtung ausprobieren. Wenn kein Treffer vorliegt, andere Schreibweisen wie `Nauheim (b Groß Gerau)` ausprobieren. Für jede Richtung prüfen, dass der Abruf aktuelle RMV-Daten liefert.
5. Die beiden voreingestellten Zeitfenster (Mo–Fr 05:30–09:00 und 15:00–19:00) kannst du ändern, löschen oder durch insgesamt bis zu acht Fenster ersetzen. Wochentage, Richtung, Verspätungsgrenze und Meldungsarten sind einstellbar. Speichern.
6. Erst nach erfolgreichem manuellen Abruf der verwendeten Quelle und Bestätigung des zulässigen Nutzungszwecks die Zeitsteuerung aktivieren.

Den Cron-Trigger kannst du im Cloudflare-Dashboard unter dem Worker kontrollieren: Ausdruck `*/5 * * * *`. Der Worker führt automatische Verkehrsabfragen nur aus, wenn die Zeitsteuerung aktiv ist, mindestens ein Push-Gerät angemeldet ist und ein aktives Zeitfenster die aktuelle Uhrzeit in Europe/Berlin umfasst. Cron-Änderungen können einige Minuten benötigen, bis sie wirksam werden. Ein Fenster über Mitternacht zählt zum Wochentag seines Starts.

## 4. iPhone-App installieren

1. Auf dem iPhone (iOS 16.4 oder neuer) **Safari** öffnen und die Worker-HTTPS-Adresse aufrufen.
2. Teilen-Menü öffnen, **Zum Home-Bildschirm** wählen und hinzufügen. Bei neueren iOS-Versionen ggf. die Option „Als Web-App öffnen“ aktivieren.
3. Safari verlassen und über das neue PendelRadar-App-Symbol starten.
4. Den persönlichen App-Code eingeben (nicht den RMV-Key).
5. In den Einstellungen unter „Dieses iPhone“ auf **Push erlauben** tippen und die iOS-Berechtigung bestätigen.
6. **Test senden** tippen. Prüfe, ob eine echte iOS-Benachrichtigung eintrifft. Wenn nicht: iOS-Mitteilungsberechtigungen, Fokus, Worker-Secrets und den Worker prüfen. Die Erfolgsmeldung in der App bestätigt nur, dass der Push-Dienst die Anfrage angenommen hat; sie garantiert nicht, dass die Mitteilung angekommen ist.
7. Zeitsteuerung aktivieren und Einstellungen speichern. In einem aktiven Fenster überprüft der Server ungefähr alle fünf Minuten die Verbindungen und meldet neu erkannte Ereignisse. Eine Testnachricht darf unabhängig vom Zeitfenster manuell ausgelöst werden.

Web Push funktioniert in iOS-Home-Bildschirm-Web-Apps ab iOS 16.4; es ist kein Apple Developer Program nötig. Für eine erneute vollständige Anmeldung nach Schlüsselwechsel zunächst alte Push-Abonnements löschen, App schließen und neu öffnen und die Anmeldung wiederholen.

## 5. Scriptable-Widgets erstellen

1. [Scriptable](https://apps.apple.com/de/app/scriptable/id1405459188) kostenlos aus dem App Store laden.
2. In PendelRadar auf **Widgets** gehen. „Widget-Skript laden“ antippen und die Datei in Dateien öffnen; dort den gesamten JavaScript-Text kopieren. Alternativ den Inhalt von `widgets/PendelRadar.js` auf dem Laptop auf das iPhone übertragen (nicht als Git-Repository mit Secrets).
3. In Scriptable auf **+** tippen, das Skript **PendelRadar** nennen und den gesamten Text einsetzen. Speichern. Einmal direkt in Scriptable ausführen, um die HTTPS-Adresse und den App-Code in den Schlüsselbund zu speichern. Beide Werte sind notwendig. Der RMV-Schlüssel bleibt geheim auf dem Worker.
4. iPhone-Home-Bildschirm lange berühren → Bearbeiten → Widget hinzufügen → Scriptable wählen. Widget in der gewünschten Größe hinzufügen.
5. Widget lange berühren → „Widget bearbeiten“. Skript PendelRadar auswählen. In „Parameter“ einen der folgenden Werte setzen:
   
   | Inhalt | Nach Darmstadt | Nach Nauheim | Automatische Richtung |
   |---|---|---|---|
   | Nächste angezeigte Verbindung | `hin|kompakt` | `zurueck|kompakt` | `auto|kompakt` |
   | Verbindungsübersicht | `hin|fahrten` | `zurueck|fahrten` | `auto|fahrten` |
   | Störungen und Hinweise | `hin|meldungen` | `zurueck|meldungen` | `auto|meldungen` |

   Ohne Parameter gilt `hin|fahrten`. Ein kleines Widget zeigt bei „fahrten“ nur die nächste Fahrt, mittlere und große Widgets bieten Platz für mehrere Verbindungen.

   **Auto-Modus:** Das Widget liest die gespeicherten Pendelzeitfenster über die geschützte API `/api/settings`. Es nutzt die Zeitzone Europe/Berlin und berücksichtigt Wochentage sowie Zeitfenster über Mitternacht. Während eines aktiven Zeitfensters zeigt es dessen Richtung. Bei Überschneidungen gilt das zuletzt begonnene Fenster, bei exakt gleichem Start die Hinfahrt. Außerhalb aller Fenster zeigt es die Richtung des nächsten bevorstehenden Fensters (auch an Folgetagen). Die Push-Zeitsteuerung muss dafür nicht aktiviert sein. Bei einem Verbindungsfehler verwendet das Widget die zuletzt gespeicherten Zeitfenster. Falls keine gültigen Zeitfenster verfügbar sind, gilt als Ersatz 05:00–11:59 Uhr Hinfahrt und sonst Rückfahrt. Der Wechsel erfolgt erst bei der nächsten Ausführung durch iOS; er ist nicht minutengenau.
   
6. Wiederhole Schritt 4 für weitere individuell konfigurierte Widgets. Ein großes Widget bietet mehr Text; bei sehr langen Meldungen bleibt die vollständige Ausgabe in der App.
7. Falls deine Scriptable-Version und iOS Sperrbildschirm-Widgets anbieten, kannst du dort den gleichen Skriptnamen und Parameter verwenden. Das Skript hat vereinfachte Layouts für Inline-, Kreis- und Rechteck-Widgets; deren tatsächliche Unterstützung hängt von der installierten Scriptable-Version ab.

Bei DB-Ersatz zeigt das aktualisierte Widget nur den Zugabschnitt mit DB-Kennzeichnung. Ein Tippen auf das Widget öffnet die App-Adresse. Scriptable fordert eine Aktualisierung nach zehn Minuten an, iOS entscheidet selbst über tatsächliche Aktualisierungen. Bei Fehlern wird ein gespeicherter Stand bis zu 24 Stunden ausdrücklich als alt gekennzeichnet. Push-Meldungen stammen separat vom Cloud-Worker und sind nicht vom Widget-Refresh abhängig.

### Update des bestehenden Widgets (Auto-Modus)

Entpacke das Update in deinen vorhandenen Projektordner und ersetze ausschließlich die enthaltenen Dateien. Deine persönliche `wrangler.jsonc`, Datenbank und Cloudflare-Secrets bleiben unverändert. Starte `npm run deploy`, um auch den aktualisierten Widget-Parameter-Generator und Download auf deiner Webseite zu veröffentlichen. Ersetze danach den gesamten Inhalt deines bestehenden Skripts „PendelRadar“ in Scriptable durch den neuen Quellcode. Die gespeicherten Zugangsdaten bleiben im Schlüsselbund erhalten. Stelle im Widget den Parameter beispielsweise auf `auto|fahrten`. Es wird kein zusätzlicher API-Key benötigt, um die Richtung anhand der Zeitfenster auszuwählen.

## 6. Kosten und Datenschutz

| Bestandteil | Erwartete Kosten / Grenze |
|---|---|
| Apple-Entwickleraccount | nicht erforderlich |
| RMV-Auskunft-API | kostenlos unter Nutzungsbedingungen, persönlicher API-Key erforderlich |
| DB Timetables | kostenloser Nutzungsplan unter den DB-Bedingungen, Client-ID und Secret erforderlich |
| Cloudflare Workers Free | 100.000 Anfragen/Tag, CPU-/Subrequest-Grenzen, begrenzte kostenlose Cron-Trigger |
| Cloudflare D1 Free | 5 Mio. gelesene und 100.000 geschriebene Zeilen/Tag, 5 GB Account-Speicher |
| Scriptable | kostenlos erhältlich |
| Domain | kostenlose workers.dev-Adresse, keine eigene Domain erforderlich |

Für einen privaten Pendler ist das vorgesehene Abfragevolumen niedrig: Bei den Standardzeitfenstern ca. 42+48=90 Checks pro Werktag; je aktiver Richtung höchstens eine automatische RMV-Abfrage pro Check, zusätzlich manuelle Abrufe mit einem kurzen Cache. Der Worker fragt zwei Richtungen nur ab, wenn beide gleichzeitig aktiv sind. Tatsächlicher Verbrauch hängt von Nutzung, Anzahl Widgets und Anbietergrenzen ab. Der Free-Tarif hat u. a. eine enge CPU-Zeitgrenze (10 ms für reguläre Worker-Aufrufe); bei Überschreitung können Anfragen oder Prüfungen scheitern. Die Anwendung ist für eine Einzelperson mit maximal drei Push-Geräten gebaut und kein garantierter 24/7-Dienst. Der Free-Plan kann sich ändern; nicht auf einen kostenpflichtigen Tarif wechseln, wenn du keine laufenden Kosten möchtest.

Der Worker speichert nur Einstellungen, den letzten normalisierten Abruf pro Richtung und Quelle, kurzzeitig benötigte DB-Planabschnitte, letzten Prüfstatus, bis zu drei Push-Abonnements und zeitlich begrenzte Hashes für die Duplikatvermeidung. Kein Tracking, keine Werbung, keine Nutzeranalyse. Die aktualisierten Abfrageergebnisse überschreiben alte Ergebnisse; es gibt keine Fahrplanhistorie. Die App speichert lokal zuletzt geladene Ergebnisse und den persönlichen App-Code. Push-Abmeldung entfernt die Geräteanmeldung serverseitig. „Alle Push-Anmeldungen löschen“ ist für verlorene Geräte gedacht. Beim Ende der Nutzung: Abonnements entfernen, Worker und D1-Datenbank in Cloudflare löschen und RMV-Zugang ggf. widerrufen.

## 7. Lokale Vorschau und Fehlerbehebung

Für eine rein visuelle Vorschau ohne Cloudflare und RMV (bekannte Beispieldaten, keine Pushs): aus dem Projektordner `python -m http.server 8080 --directory public` (unter manchen Systemen `python3` oder unter Windows `py -3` statt `python`). Im Browser `http://localhost:8080` öffnen und „Nur Vorschau ansehen“ tippen. Das ist keine Live-Verbindung.

Für lokale Worker-Entwicklung: `.dev.vars.example` zu `.dev.vars` kopieren, Werte lokal eintragen, `npm run db:local` und `npm run dev` ausführen. Lokale Entwicklungsdaten sind getrennt von der Cloud-Datenbank. Das Testen auf einem physischen iPhone benötigt HTTPS und die Homescreen-App.

- Unbekannter App-Code: ACCESS_TOKEN im Worker und im Gerät überprüfen. Es ist nicht der RMV-Schlüssel.
- Keine Daten: RMV-Key, Haltestellenauswahl und RMV-Antwort prüfen. Nicht verfügbare Daten werden nicht als Störung ausgegeben.
- Push funktioniert nur bei geöffneter App? Sicherstellen, dass iOS eine echte Homescreen-Web-App installiert hat, VAPID-Werte korrekt sind und Cron aktiv ist. Kontrolle in App-Einstellungen → letzte Hintergrundprüfung. Alte Push-Anmeldung ggf. entfernen.
- Widget-Daten alt: In PendelRadar abrufen, Scriptable öffnen, Token prüfen; iOS kann Widget-Aktualisierungen verzögern.
- Aktualisierung: Quellcode ändern, `npm ci`, `npm test`, `npm run deploy`. Vor einer Änderung an den VAPID-Keys die Push-Anmeldungen verwalten.
- Datenschutz: Keine `.dev.vars`, Schlüssel oder API-Antworten öffentlich posten. Der persönliche App-Code kann mit einem neuen Cloudflare-Secret rotiert werden.

## Projektstruktur

```
public/                     App-HTML, CSS, JS, Manifest, Service Worker, Icons und Widget-Download
src/core.js                 RMV-Normalisierung, Zeitfenster und Meldungslogik
src/worker.js               geschützte API, Quellenwahl, Cache, D1, Cron und Web Push
src/db.js                   DB Timetables XML-Adapter und Zugabschnitt
widgets/PendelRadar.js      Scriptable-Quellcode (identisch zum Download in public/)
scripts/keys.mjs            Generator für Zugriffscode und VAPID-Schlüssel
tests/                      automatisierte Tests mit künstlichen RMV- und Push-Antworten
schema.sql                  D1-Schema
wrangler.jsonc              Cloudflare-Worker-Konfiguration
package.json, package-lock.json   Abhängigkeiten
```

Ausschließlich nötige quelloffene Abhängigkeiten: `wrangler` und `@block65/webcrypto-web-push` (MIT, Version 2.0.0, kompatibel mit Apple-Web-Push). Der Quellcode ist zum eigenen Bearbeiten und privaten Nutzen bereitgestellt; externe Daten und RMV-Logo unterliegen den jeweiligen Bedingungen.

## Offizielle Quellen (geprüft bei Erstellung)

- [RMV Entwickler-Service](https://www.rmv.de/c/de/fahrplan/fahrplaene/service-fuer-entwickler)
- [RMV Nutzungsbedingungen](https://www.rmv.de/s/de/rmv-open-data/nutzungsbedingung)
- [HAFAS-API-Dokumentation (VBB, allgemeines Schnittstellenformat)](https://www.vbb.de/fileadmin/user_upload/VBB/Dokumente/API-Datensaetze/hafas-api-dokumentation.pdf)
- [Apple: Web Push für Home-Bildschirm-Apps](https://developer.apple.com/de/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
- [Cloudflare: Workers-Preise](https://developers.cloudflare.com/workers/platform/pricing/), [Limits](https://developers.cloudflare.com/workers/platform/limits/), [D1-Preise](https://developers.cloudflare.com/d1/platform/pricing/), [Cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [Scriptable](https://scriptable.app/), [ListWidget-Dokumentation](https://docs.scriptable.app/listwidget/)
- [WebCrypto Web Push](https://github.com/block65/webcrypto-web-push)
- Alternativen geprüft: Die inoffizielle DB-REST-Schnittstelle hat dokumentierte Verfügbarkeits- und Quotenprobleme. Transitous ist eine gute gemeinnützige Quelle, verlangt jedoch Abstimmung bei automatisierten oder rechenintensiven Abfragen; deshalb wird sie hier nicht automatisch verwendet.
