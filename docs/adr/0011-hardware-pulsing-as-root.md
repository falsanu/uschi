# Hardware-Pulsing statt Software-Pulsing: der Dienst läuft als root, Onboard-Audio ist aus

Die horizontalen Streifen auf dem LED-Panel bei niedriger Helligkeit (#68, #70) kamen vom Software-Pulsing: Mit `--led-no-hardware-pulse` erzeugt der Pi die OE-Pulse per Busy-Wait, und gerade die kurzen Pulse bei niedriger Helligkeit oder dunklen Pixeln werden dabei ungenau. Die Diagnose aus #70 („FM6126A-Modulationstiming") war falsch.

Beleg (11.12.2026, klaus, menschliches Flicker-Gate nach ADR-0001): hzeller-Demo `-D4`, Helligkeit 20, sonst identische Flags — ohne Hardware-Pulsing Streifen, mit Hardware-Pulsing ruhig. Danach mit Uschi selbst: Lagerfeuer bei Helligkeit 13, Lavalampe und Schul-HUD (20) ruhig.

Entschieden:

- **Hardware-Pulsing ist der Default** für die Node-Module (`packages/shared/src/config.ts`) und den Video-Player. `LED_HARDWARE_PULSE=0` schaltet zurück auf Software-Pulsing, nur zum Debuggen.
- **Der Dienst `uschi2026` läuft als root**: Hardware-Pulsing braucht Zugriff auf `/dev/mem`. Damit läuft auch der Webserver als root. Bewusst in Kauf genommen (Heimnetz, ein Nutzer); den Display-Prozess allein als root zu starten wäre sauberer, ist aber wegen des IPC-Kanals (ADR-0008) aufwendiger und erst dann dran, wenn es sich lohnt.
- **Onboard-Audio ist aus**: `dtparam=audio=off` in `/boot/firmware/config.txt` **und** `blacklist snd_bcm2835` in `/etc/modprobe.d/blacklist-rgb-matrix.conf` — die config.txt-Zeile allein hat das Modul auf klaus nicht verhindert, und die Matrix-Bibliothek verweigert mit geladenem Modul den Start. Uschi nutzt das Onboard-Audio nicht.
- `deploy/bootstrap-pi.sh` und `deploy/uschi2026.service` setzen beides bei einer Neuinstallation.

Folge: Niedrige Helligkeiten sind wieder frei wählbar; der Workaround `LED_AMBIENCE_BRIGHTNESS=90` entfällt. Das Lagerfeuer läuft mit Default 50.
