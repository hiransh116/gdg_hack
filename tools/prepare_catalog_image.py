"""Crop a listing screenshot and re-encode as PNG without metadata.

Only send the resulting image to the extraction API after visual review.
Requires Pillow. Coordinates are proportions of the original image.
"""
import argparse
from pathlib import Path

from PIL import Image, ImageOps


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--top", type=float, required=True, help="Fraction of image height to remove from top (e.g. 0.17)")
    parser.add_argument("--left", type=float, default=0.0, help="Fraction of image width to remove from left")
    args = parser.parse_args()
    if not 0 <= args.top < 0.8 or not 0 <= args.left < 0.8:
        parser.error("crop fractions must be between 0 and 0.8")
    if args.output.suffix.lower() != ".png" or args.input.resolve() == args.output.resolve():
        parser.error("output must be a different PNG file")
    with Image.open(args.input) as src:
        img = ImageOps.exif_transpose(src).convert("RGB")
        w, h = img.size
        cropped = img.crop((int(w * args.left), int(h * args.top), w, h))
        clean = Image.new("RGB", cropped.size)
        clean.paste(cropped)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        clean.save(args.output, format="PNG")
    print(f"Saved {args.output}. Review the crop before uploading.")


if __name__ == "__main__":
    main()
