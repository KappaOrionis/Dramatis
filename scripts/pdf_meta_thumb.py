#!/usr/bin/env python3
"""Extract PDF page count, text-layer presence, and page-1 JPEG thumbnail via PyMuPDF."""

import json
import os
import sys


def main() -> int:
    if len(sys.argv) < 3:
        sys.stderr.write("Usage: pdf_meta_thumb.py <pdf_path> <thumb_out_jpg>\n")
        return 1

    pdf_path = sys.argv[1]
    thumb_out = sys.argv[2]

    try:
        import fitz  # PyMuPDF
    except Exception as exc:
        sys.stderr.write(f"PyMuPDF import failed: {exc}\n")
        return 2

    doc = fitz.open(pdf_path)
    try:
        page_count = len(doc)
        sample_chars = sum(
            len(doc[i].get_text("text").strip()) for i in range(min(5, page_count))
        )
        has_text_layer = sample_chars >= 50
        has_thumbnail = False

        if page_count > 0:
            page = doc[0]
            rect = page.rect
            target_width = 180.0
            zoom = target_width / max(rect.width, 1.0)
            zoom = max(0.15, min(zoom, 1.5))
            pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
            out_dir = os.path.dirname(os.path.abspath(thumb_out))
            if out_dir:
                os.makedirs(out_dir, exist_ok=True)
            pix.save(thumb_out, jpg_quality=82)
            has_thumbnail = os.path.isfile(thumb_out) and os.path.getsize(thumb_out) > 0

        print(
            json.dumps(
                {
                    "page_count": page_count,
                    "has_text_layer": has_text_layer,
                    "has_thumbnail": has_thumbnail,
                }
            )
        )
    finally:
        doc.close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
