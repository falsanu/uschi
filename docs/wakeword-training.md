# Wake-Word „Hey Uschi" trainieren (#2)

Uschis Mikrofon-Prozess erkennt ein Wake-Word mit [openWakeWord](https://github.com/dscripka/openWakeWord)
lokal auf dem Pi. Ein Modell für „Hey Uschi" gibt es nicht fertig, es wird
einmal in Google Colab trainiert (GPU, ~25 GB Trainingsdaten). Ergebnis ist
eine Datei `hey_uschi.onnx`, die auf den Pi kommt.

Grundlage ist das Notebook
[openwakeword-colab-2026](https://github.com/alfiedennen/openwakeword-colab-2026)
(`train_wakeword.ipynb`, geprüft am 19.12.2026). Es erzeugt seine
Trainingsbeispiele mit einer englischen Stimme. Für „Hey Uschi" kommen
deutsche [Piper-Stimmen](https://huggingface.co/rhasspy/piper-voices/tree/main/de/de_DE)
dazu: `de_DE-mls-medium` (236 Sprecher) plus sieben Einzelstimmen. Ihre
Beispiele sind 22 kHz; Zelle 12 des Notebooks rechnet alles auf 16 kHz um.

> Ungetestet: Niemand hat dieses Notebook bisher mit deutschen Stimmen
> durchlaufen lassen. Deshalb gibt es vor dem langen Lauf eine Hörprobe.

## Ablauf

1. [Notebook in Colab öffnen](https://colab.research.google.com/github/alfiedennen/openwakeword-colab-2026/blob/main/train_wakeword.ipynb),
   mit dem Google-Konto anmelden, **Datei → Kopie in Drive speichern** (sonst
   gehen die Änderungen verloren).
2. **Laufzeit → Laufzeittyp ändern**: GPU (L4 mit Colab Pro: ~75–90 min;
   kostenlose T4: ~2,5 h, plus etwas Zeit für die deutschen Stimmen).
3. **Vorher** die [Python-3.13-Korrektur](#python-313-korrektur) in Zelle 1
   und Zelle 8 machen, dann Zellen 1–6 einzeln ausführen (Installation,
   Repos, Patches A–E).
4. **Unter der Patch-Zelle (Patch A–E)** eine **neue** Code-Zelle einfügen
   (Maus unter die Zelle → „+ Code“), Inhalt aus
   [Zelle 2b](#zelle-2b-deutsche-stimmen) unten, ausführen. Keine
   bestehende Zelle ersetzen: 2b braucht die geklonten Repos aus Zelle 2
   und die Patches.
5. Darunter eine weitere Zelle mit der [Hörprobe](#hörprobe) einfügen und
   ausführen. Klingt „Hey Uschi" deutsch und verständlich? Wenn nicht: hier
   stoppen.
6. In **Zelle 10** (Trainings-Config) die zwei Zeilen und die
   Negativ-Phrasen ändern, siehe [Zelle 10](#zelle-10).
7. **Laufzeit → Nach der aktuellen Zelle ausführen** (oder alle restlichen
   Zellen der Reihe nach). Die letzte Zelle lädt `hey_uschi.onnx` herunter.
8. Datei an Claude/Jan geben: [Auf den Pi](#auf-den-pi).

## Python-3.13-Korrektur

Colab läuft seit Herbst 2026 mit Python 3.13; `piper-phonemize-cross` hat
nur Pakete bis 3.12 (`No matching distribution found`). Gebraucht wird es
hier nicht: die deutschen Stimmen laufen über `piper-tts` (abi3-Paket, auch
für 3.13), das einen eigenen espeak-Phonemizer mitbringt.

**Zelle 1** (Installation): die Zeile

```
!pip install -q piper-phonemize-cross
```

löschen, und weiter unten

```
from piper_phonemize import phonemize_espeak
```

ersetzen durch

```
from piper.phonemize_espeak import EspeakPhonemizer
```

**Zelle 8** (Prüfung): in der Liste der Module `'piper_phonemize', `
löschen (die Zeile mit `'piper', 'openwakeword'`).

## Zelle 2b: deutsche Stimmen

```python
# ── 2b. Deutsche Piper-Stimmen statt libritts (Uschi, #2) ──
import os, subprocess

VOICE_DIR = '/content/piper-voices-de'
BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/de/de_DE'
VOICES = [
    'mls/medium/de_DE-mls-medium',            # 236 Sprecher
    'thorsten/medium/de_DE-thorsten-medium',
    'thorsten_emotional/medium/de_DE-thorsten_emotional-medium',
    'kerstin/low/de_DE-kerstin-low',
    'ramona/low/de_DE-ramona-low',
    'karlsson/low/de_DE-karlsson-low',
    'pavoque/low/de_DE-pavoque-low',
    'eva_k/x_low/de_DE-eva_k-x_low',
]
os.makedirs(VOICE_DIR, exist_ok=True)
paths = []
for v in VOICES:
    name = v.split('/')[-1]
    for ext in ('.onnx', '.onnx.json'):
        dst = f'{VOICE_DIR}/{name}{ext}'
        if not os.path.exists(dst) or os.path.getsize(dst) == 0:
            subprocess.run(['wget', '-q', '--tries=5', '-O', dst, f'{BASE}/{v}{ext}'], check=True)
    paths.append(f'{VOICE_DIR}/{name}.onnx')
    print('  ok', name)

# train.py ruft generate_samples() ohne Modell auf (Patch E: libritts).
# Eine spätere Definition im selben Modul gewinnt: sie leitet auf die
# deutschen Piper-Stimmen (generate_samples_onnx) um.
MARK = '# ── PATCH: German Piper voices'
OVERRIDE = f'''

{MARK} (Uschi wake word) ──
GERMAN_VOICES = {paths!r}

# GPU nur, wenn onnxruntime sie wirklich anbietet (sonst CPU, reicht für kurze Clips)
import onnxruntime as _ort
_PIPER_CUDA = "CUDAExecutionProvider" in _ort.get_available_providers()
# idempotent: a reload of this module must not wrap the wrapper (RecursionError)
if not hasattr(PiperVoice, "_uschi_load"):
    PiperVoice._uschi_load = staticmethod(PiperVoice.load)
    PiperVoice.load = staticmethod(
        lambda m, use_cuda=False, **kw: PiperVoice._uschi_load(m, use_cuda=_PIPER_CUDA, **kw))

def generate_samples(text, output_dir, model=None, **kwargs):
    for key in ("batch_size", "auto_reduce_batch_size", "slerp_weights", "verbose"):
        kwargs.pop(key, None)
    return generate_samples_onnx(text=text, output_dir=output_dir, model=GERMAN_VOICES, **kwargs)
'''
for f in ['/content/piper-sample-generator/generate_samples.py',
          '/content/openwakeword/openwakeword/generate_samples.py']:
    assert os.path.exists(f), (f'{f} fehlt: Zelle 2 (Clone repos) und die Patch-Zelle '
                               '(Patch A–E) müssen VOR dieser Zelle laufen')
    src = open(f).read()
    if MARK in src:  # an older version of this patch: replace it
        src = src[:src.index(MARK)].rstrip() + '\n'
    with open(f, 'w') as out:
        out.write(src + OVERRIDE)
    print('  patched', f)
```

## Hörprobe

```python
import sys, glob, shutil
import IPython.display as ipd
sys.path.insert(0, '/content/piper-sample-generator')
import generate_samples as gs

shutil.rmtree('/content/preview', ignore_errors=True)
# sechs der 236 mls-Sprecher ...
gs.generate_samples(text=['hey uschi'], output_dir='/content/preview/mls', max_samples=6,
                    length_scales=[1.0], noise_scales=[0.667], noise_scale_ws=[0.8])
# ... und jede Einzelstimme einmal
for p in gs.GERMAN_VOICES[1:]:
    name = p.split('/')[-1].replace('.onnx', '')
    gs.generate_samples_onnx(text=['hey uschi'], output_dir=f'/content/preview/{name}', model=p,
                             max_samples=1, length_scales=[1.0])
for f in sorted(glob.glob('/content/preview/**/*.wav', recursive=True)):
    print(f)
    ipd.display(ipd.Audio(f))
```

## Zelle 10

Die zwei markierten Zeilen ersetzen:

```python
TARGET_PHRASE = ['hey uschi']
MODEL_NAME    = 'hey_uschi'
```

und im `config`-Block die leere Liste `'custom_negative_phrases': [],`
ersetzen. Das sind ähnlich klingende deutsche Phrasen, bei denen Uschi
**nicht** aufwachen soll (die automatisch erzeugten Gegenbeispiele des
Notebooks sind englisch):

```python
    'custom_negative_phrases': [
        'uschi', 'hey du', 'hey', 'hey ute', 'hey uwe', 'hey jutta',
        'hey susi', 'hey sushi', 'sushi', 'hey lucy', 'hey usch',
        'duschen', 'kuscheln', 'huschen', 'muschel', 'hey mutti',
        'hey schatz', 'hey uschis', 'he du schi', 'ei uschi',
    ],
```

Sonst nichts ändern.

## Auf den Pi

openWakeWord liegt auf klaus in `/opt/uschi2026/.venv-voice`
(`deploy/install-voice.sh`). Das Modell kommt außerhalb der synchronisierten
Ordner nach `/opt/uschi2026/wakeword/hey_uschi.onnx`, dann in die `.env`
(vorher Sicherung, ADR-0010):

```
USCHI_WAKEWORD_MODEL=/opt/uschi2026/wakeword/hey_uschi.onnx
USCHI_WAKEWORD_PYTHON=/opt/uschi2026/.venv-voice/bin/python
USCHI_WAKEWORD_THRESHOLD=0.5
```

Nach `sudo systemctl restart uschi2026` meldet das Log
`[voice] wakeword: ready …`; jede Erkennung erscheint als
`[voice] wake word: wake hey_uschi 0.87`.

Feinjustierung: wacht Uschi bei Fernsehen oder Gesprächen auf,
`USCHI_WAKEWORD_THRESHOLD` auf 0,6–0,7 heben, oder neu trainieren mit
`max_negative_weight` 3000 statt 1500 (Zelle 10). Reagiert sie zu selten,
Schwelle auf 0,4 senken oder `n_samples` auf 4000 erhöhen.
