#!/usr/bin/env python3
"""Wake-word helper for Uschi's mic loop (#2).

Reads 16 kHz mono S16LE PCM on stdin (fed by `uschi-cli voice`, which owns
arecord) and prints one line "wake <model> <score>" per detection on stdout.
Runs openWakeWord locally (ONNX), nothing leaves the Pi.

--model is a path to a .onnx/.tflite model (e.g. a custom "Uschi" model)
or the name of a pre-trained openWakeWord model (e.g. hey_jarvis).
"""
import argparse
import sys

import numpy as np

FRAME_SAMPLES = 1280  # 80 ms at 16 kHz, openWakeWord's native frame


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--threshold", type=float, default=0.5)
    args = parser.parse_args()

    from openwakeword.model import Model

    if not (args.model.endswith(".onnx") or args.model.endswith(".tflite")):
        # a pre-trained name: make sure the model files are on disk
        from openwakeword.utils import download_models

        download_models(model_names=[args.model])
    framework = "tflite" if args.model.endswith(".tflite") else "onnx"
    model = Model(wakeword_models=[args.model], inference_framework=framework)
    print(f"ready {args.model} threshold={args.threshold}", flush=True)

    frame_bytes = FRAME_SAMPLES * 2
    stdin = sys.stdin.buffer
    buffer = b""
    while True:
        data = stdin.read(frame_bytes)
        if not data:
            return 0
        buffer += data
        while len(buffer) >= frame_bytes:
            frame, buffer = buffer[:frame_bytes], buffer[frame_bytes:]
            scores = model.predict(np.frombuffer(frame, dtype=np.int16))
            for name, score in scores.items():
                if score >= args.threshold:
                    print(f"wake {name} {score:.2f}", flush=True)
                    model.reset()


if __name__ == "__main__":
    sys.exit(main())
