# Wake-Word „Hey Uschi" trainieren (#2)

Uschis Mikrofon-Prozess erkennt ein Wake-Word mit [openWakeWord](https://github.com/dscripka/openWakeWord)
lokal auf dem Pi. Ein Modell für „Hey Uschi" gibt es nicht fertig, es wird
einmal in Google Colab trainiert (GPU, ~25 GB Trainingsdaten). Ergebnis ist
eine Datei `hey_uschi.onnx`, die auf den Pi kommt.

Grundlage ist das Notebook
[openwakeword-colab-2026](https://github.com/alfiedennen/openwakeword-colab-2026)
(`train_wakeword.ipynb`, geprüft am 19.12.2026). Es spricht seine
Trainingsbeispiele englisch aus. Zelle 2b ändert das: 80 % der Clips kommen
aus dem Modell des Notebooks (`libritts`, 904 Sprecher), aber mit deutscher
Lautschrift, 20 % von sechs deutschen Piper-Stimmen. Das deutsche
`de_DE-mls-medium` (236 Sprecher) taugt nicht: kurze Phrasen sind
unverständlich und bis zu 6 s lang, das Trainingsfenster hat 2 s.

> Stand 19.12.2026: In Colab trainiert und auf klaus eingeschaltet, mit
> Schwelle 0,3. Jans Stimme löst aus (Werte 0,32–0,99). Test mit künstlichen
> Stimmen: 8 von 27 bei Schwelle 0,5, 13 von 27 bei 0,3, bei starkem Rauschen
> 0; keine Fehlauslösung in 7,6 min Text, aber „Hey Sushi" und „Uschi" allein
> wecken oft. Im stillen Raum löst das Modell auf klaus rund 15-mal pro
> Minute aus (Werte bis 0,88); `mic-loop.ts` verwirft Treffer, wenn der Pegel
> davor unter `USCHI_WAKEWORD_MIN_LEVEL` lag (Standard: das Doppelte von
> `USCHI_VAD_THRESHOLD`; „ignored, too quiet" im Log). Ein
> nächstes Training braucht daher stille Aufnahmen dieses Mikrofons als
> Gegenbeispiele. Offen: andere Stimmen, Fernseher, Dauerbetrieb.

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

Enthält auch die Reparaturen, ohne die die Trainingszellen abbrechen
(openwakeword im Suchpfad, Aussprache von „uschi“, WAV-Laden ohne
torchcodec). Darf mehrfach laufen.

```python
# ── 2b. "Hey Uschi" mit deutscher Aussprache + Reparaturen (Uschi, #2) ──
import os, subprocess, sys, sysconfig

ROOT = '/content'
PSG, OWW = f'{ROOT}/piper-sample-generator', f'{ROOT}/openwakeword'
VOICE_DIR = f'{ROOT}/piper-voices-de'
TARGETS = [f'{PSG}/generate_samples.py', f'{OWW}/openwakeword/generate_samples.py']
DATA = f'{OWW}/openwakeword/data.py'
for f in TARGETS + [DATA]:
    assert os.path.exists(f), (f'{f} fehlt: Zelle 2 (Clone repos) und die Patch-Zelle '
                               '(Patch A–E) müssen VOR dieser Zelle laufen')

BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/de/de_DE'
os.makedirs(VOICE_DIR, exist_ok=True)
paths = []
for v in ['thorsten/medium/de_DE-thorsten-medium',
          'thorsten_emotional/medium/de_DE-thorsten_emotional-medium',
          'kerstin/low/de_DE-kerstin-low', 'ramona/low/de_DE-ramona-low',
          'karlsson/low/de_DE-karlsson-low', 'pavoque/low/de_DE-pavoque-low']:
    name = v.split('/')[-1]
    for ext in ('.onnx', '.onnx.json'):
        dst = f'{VOICE_DIR}/{name}{ext}'
        if not os.path.exists(dst) or os.path.getsize(dst) == 0:
            subprocess.run(['curl', '-sfL', '--retry', '5', '-o', dst, f'{BASE}/{v}{ext}'], check=True)
    paths.append(f'{VOICE_DIR}/{name}.onnx')


def patch(path, mark, code):
    """Hängt code an path an; eine ältere Fassung wird ersetzt."""
    src = open(path).read()
    if mark in src:
        src = src[:src.index(mark)].rstrip() + '\n'
    with open(path, 'w') as out:
        out.write(f'{src}\n\n{mark} ──\n{code}')


# 1. Clips: 80 % libritts (904 Sprecher, zufällig gemischt), 20 % deutsche
#    Stimmen. Beide bekommen deutsche Lautschrift vorgegeben.
GENERATOR = f'GERMAN_VOICES = {paths!r}\nLIBRITTS = "{PSG}/models/en_US-libritts_r-medium.pt"\n' + '''
import random as _random

_LOADED = {}

def _german_ipa(text):
    # espeak liest "hey" deutsch als "hai"; gesprochen wird es "hej"
    words = ["hˈeɪ" if w == "hey" else "".join(p for s in _PHONEMIZER.phonemize("de", w) for p in s)
             for w in text.lower().split()]
    return " ".join(words) + _random.choice(["!", "!", "."])

def _trim(audio, sr):
    hop = sr // 100
    rms = np.array([np.sqrt(np.mean(audio[i:i + hop] ** 2)) for i in range(0, len(audio), hop)])
    loud = np.where(rms > 0.05 * max(rms.max(), 1e-6))[0]
    return audio[max(0, loud[0] - 3) * hop:(loud[-1] + 4) * hop] if len(loud) else audio

def _libritts(texts):
    if "pt" not in _LOADED:
        model = torch.load(LIBRITTS, weights_only=False, map_location="cpu").eval()
        _LOADED["pt"] = model.cuda() if torch.cuda.is_available() else model
        _LOADED["cfg"] = json.load(open(LIBRITTS + ".json", encoding="utf-8"))
    cfg = _LOADED["cfg"]
    # das kurze "u" der englischen Sprecher klingt wie "o": meist lang vorgeben
    ipa = [_german_ipa(t) for t in texts]
    ipa = [p.replace("ˈʊʃiː", "ˈuːʃi") if _random.random() < 0.7 else p for p in ipa]
    ids = [get_phonemes("de", cfg, p, False, True) for p in ipa]
    longest = max(map(len, ids))
    speakers = [torch.LongTensor([_random.randrange(cfg["num_speakers"]) for _ in ids]) for _ in "ab"]
    with torch.no_grad():
        audio, lengths = generate_audio(
            _LOADED["pt"], *speakers, [i + [1] * (longest - len(i)) for i in ids], _random.uniform(0.2, 0.8),
            _random.uniform(0.6, 0.9), _random.uniform(0.6, 0.9), _random.uniform(0.9, 1.3), None)
    return [(audio[i, 0, :int(lengths[i].sum())].cpu().numpy(), cfg["audio"]["sample_rate"])
            for i in range(len(ids))]

def _piper(text):
    path = _random.choice(GERMAN_VOICES)
    if path not in _LOADED:
        _LOADED[path] = PiperVoice.load(path)
    voice = _LOADED[path]
    ids = get_phonemes("de", {"phoneme_id_map": voice.config.phoneme_id_map}, _german_ipa(text), False, True)
    audio = voice.phoneme_ids_to_audio(ids, SynthesisConfig(
        speaker_id=_random.randrange(voice.config.num_speakers), length_scale=_random.uniform(0.9, 1.4),
        noise_scale=_random.uniform(0.5, 0.8), noise_w_scale=_random.uniform(0.3, 0.8)))
    return np.asarray(audio[0] if isinstance(audio, tuple) else audio).flatten(), voice.config.sample_rate

def generate_samples(text, output_dir, model=None, max_samples=None, file_names=None, **kwargs):
    """Ersetzt die Fassung oben: 16-kHz-Clips ohne Stille am Rand."""
    from scipy.signal import resample_poly
    texts = [text] if isinstance(text, str) else list(text)
    n = max_samples or len(texts)
    names = list(file_names) if file_names else [f"{i}.wav" for i in range(n)]
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    for start in range(0, n, 25):
        idx = list(range(start, min(start + 25, n)))
        german = {i for i in idx if _random.random() < 0.2}
        rest = [i for i in idx if i not in german]
        clips = {i: _piper(texts[i % len(texts)]) for i in german}
        if rest:
            clips.update(zip(rest, _libritts([texts[i % len(texts)] for i in rest])))
        for i, (audio, sr) in clips.items():
            audio = resample_poly(_trim(audio, sr), 16000, sr)
            audio = audio / max(np.abs(audio).max(), 1e-6) * _random.uniform(0.4, 0.9)
            with wave.open(str(out / names[i]), "wb") as f:
                f.setnchannels(1)
                f.setsampwidth(2)
                f.setframerate(16000)
                f.writeframes((audio * 32767).astype(np.int16).tobytes())
        if (start // 25) % 10 == 9:
            print(f"  {idx[-1] + 1}/{n} Clips", flush=True)
'''
for f in TARGETS:
    patch(f, '# ── PATCH: German Piper voices', GENERATOR)

# 2. "uschi" fehlt im englischen Aussprachewörterbuch (sonst wird das nicht
#    installierte DeepPhonemizer verlangt); neue torchaudio-Versionen laden
#    WAVs nur mit torchcodec, soundfile genügt.
patch(DATA, '# ── PATCH: Uschi data.py', '''
pronouncing.init_cmu()
if not pronouncing.phones_for_word("uschi"):
    pronouncing.lookup["uschi"].append("UH1 SH IY0")

def _sf_load(uri, frame_offset=0, num_frames=-1, normalize=True, channels_first=True, **kwargs):
    import soundfile
    data, sr = soundfile.read(str(uri), start=frame_offset, frames=num_frames, dtype="float32", always_2d=True)
    audio = torch.from_numpy(data)
    return (audio.t().contiguous() if channels_first else audio), sr
torchaudio.load = _sf_load
''')

# 3. train.py läuft als eigener Prozess und findet openwakeword nur so.
with open(os.path.join(sysconfig.get_paths()['purelib'], 'openwakeword_src.pth'), 'w') as f:
    f.write(OWW + '\n')

# Probe in einem frischen Prozess, wie ihn die Trainingszellen starten
probe = f'''
import sys; sys.path.insert(0, {PSG!r})
import openwakeword.train
from openwakeword.data import generate_adversarial_texts
from generate_samples import generate_samples
generate_adversarial_texts("hey uschi", N=5, include_partial_phrase=1.0, include_input_words=0.2)
generate_samples(["hey uschi"], {ROOT + "/preview"!r}, max_samples=16)
'''
subprocess.run(['rm', '-rf', f'{ROOT}/preview'])
r = subprocess.run([sys.executable, '-W', 'ignore', '-c', probe], capture_output=True, text=True, cwd='/tmp')
if r.returncode:
    print(r.stderr[-3000:])
assert r.returncode == 0, 'Probe fehlgeschlagen: bitte die Meldung oben schicken'
print('OK: 16 Hörproben liegen in', f'{ROOT}/preview')
```

## Hörprobe

```python
import glob
import IPython.display as ipd
for f in sorted(glob.glob('/content/preview/*.wav')):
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
Notebooks sind englische Wörter). `* 30` gibt ihnen Gewicht, sonst käme
jede nur einmal unter 2000 Clips vor:

```python
    'custom_negative_phrases': [
        'uschi', 'hey du', 'hey', 'hey ute', 'hey uwe', 'hey jutta',
        'hey susi', 'hey sushi', 'sushi', 'hey lucy', 'hey usch',
        'duschen', 'kuscheln', 'huschen', 'muschel', 'hey mutti',
        'hey schatz', 'he du', 'tschüssi', 'hey siri',
    ] * 30,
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
USCHI_WAKEWORD_THRESHOLD=0.3
```

Nach `sudo systemctl restart uschi2026` meldet das Log
`[voice] wakeword: ready …`; jede Erkennung erscheint als
`[voice] wake word: wake hey_uschi 0.87`.

Feinjustierung: wacht Uschi bei Fernsehen oder Gesprächen auf,
`USCHI_WAKEWORD_THRESHOLD` auf 0,5–0,7 heben, oder neu trainieren mit
`max_negative_weight` 3000 statt 1500 (Zelle 10). Reagiert sie zu selten,
mit `n_samples` 4000 neu trainieren.
