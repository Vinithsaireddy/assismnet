"""Record one labeled episode with volunteer consent. Do not record actual exams."""
import argparse
import json
import time
import uuid
from pathlib import Path

import cv2

parser = argparse.ArgumentParser()
parser.add_argument("--consent", action="store_true", required=True)
parser.add_argument("--label", choices=["phone", "negative"], required=True)
parser.add_argument("--conditions", required=True, help="Comma separated non-identifying labels")
parser.add_argument("--seconds", type=int, default=12, choices=range(5, 31))
parser.add_argument("--camera", type=int, default=0)
args = parser.parse_args()
folder = Path(__file__).parent / "recordings" / uuid.uuid4().hex
camera = cv2.VideoCapture(args.camera)
try:
    if not camera.isOpened():
        raise SystemExit("No camera available")
    folder.mkdir(parents=True, mode=0o700)
    start = time.monotonic()
    next_frame = start
    while time.monotonic() - start < args.seconds:
        ok, image = camera.read()
        if not ok:
            raise SystemExit("Capture interrupted. Incomplete folder excluded.")
        now = time.monotonic()
        if now < next_frame:
            continue
        image = cv2.resize(image, (320, 240), interpolation=cv2.INTER_AREA)
        name = f"{round((now-start)*1000):06d}.jpg"
        if not cv2.imwrite(str(folder / name), image, [cv2.IMWRITE_JPEG_QUALITY, 78]):
            raise SystemExit("Failed to write sample")
        next_frame = now + .65
    (folder / "labels.json").write_text(json.dumps(dict(
        positive=args.label == "phone", seconds=args.seconds,
        conditions=[s.strip() for s in args.conditions.split(",") if s.strip()])))
    print(folder)
finally:
    camera.release()
