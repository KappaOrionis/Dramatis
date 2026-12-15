import json
import os
import subprocess
import sys
import tempfile


def write_status(
    status_file: str | None,
    stage: str,
    detail: str,
    page_current: int = 0,
    page_total: int = 0,
) -> None:
    if not status_file:
        return
    try:
        os.makedirs(os.path.dirname(status_file), exist_ok=True)
        tmp = f"{status_file}.tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(
                {
                    "stage": stage,
                    "detail": detail,
                    "page_current": page_current,
                    "page_total": page_total,
                },
                fh,
                ensure_ascii=False,
            )
        os.replace(tmp, status_file)
    except Exception:
        pass


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    if len(sys.argv) < 2:
        sys.stderr.write("Usage: pdf_extract_ocr.py <pdf_path>\n")
        return 1

    pdf_path = sys.argv[1]
    if not os.path.exists(pdf_path):
        sys.stderr.write(f"PDF not found: {pdf_path}\n")
        return 1

    status_file = os.environ.get("DRAMATIS_IMPORT_STATUS_FILE")

    try:
        import fitz  # PyMuPDF
    except ImportError as exc:
        sys.stderr.write(f"PyMuPDF (fitz) missing: {exc}\n")
        return 1

    doc = fitz.open(pdf_path)
    total_pages = len(doc)
    write_status(
        status_file,
        "extracting",
        f"Lecture de la couche texte PDF ({total_pages} pages)…",
        0,
        total_pages,
    )

    pages_text: list[str] = []
    total_chars = 0

    for page in doc:
        txt = (page.get_text("text") or "").strip()
        pages_text.append(txt)
        total_chars += len(txt)

    # If native PDF text layer is missing/empty across the document, prefer Windows WinRT OCR on Windows, else RapidOCR.
    if total_chars < 80 and total_pages > 0:
        winrt_script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "winrt_ocr_batch.ps1")
        winrt_ok = False

        if os.name == "nt" and os.path.exists(winrt_script):
            try:
                with tempfile.TemporaryDirectory(prefix="dramatis_winrt_") as tmpdir:
                    img_dir = os.path.join(tmpdir, "pages")
                    os.makedirs(img_dir, exist_ok=True)
                    out_txt = os.path.join(tmpdir, "ocr_out.txt")

                    for idx, page in enumerate(doc):
                        if idx == 0 or idx == total_pages - 1 or (idx + 1) % 10 == 0:
                            write_status(
                                status_file,
                                "ocr",
                                f"Préparation des pages pour OCR ({idx + 1} / {total_pages})…",
                                idx + 1,
                                total_pages,
                            )
                        pix = page.get_pixmap(dpi=150)
                        pix.save(os.path.join(img_dir, f"page_{idx + 1:05d}.png"))

                    cmd = [
                        "powershell",
                        "-NoProfile",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-File",
                        winrt_script,
                        "-InputDir",
                        img_dir,
                        "-OutputFile",
                        out_txt,
                        "-TotalPages",
                        str(total_pages),
                    ]
                    if status_file:
                        cmd.extend(["-StatusFile", status_file])

                    proc = subprocess.run(cmd, capture_output=True, text=True)
                    if proc.returncode == 0 and os.path.exists(out_txt):
                        with open(out_txt, "r", encoding="utf-8", errors="replace") as fh:
                            winrt_text = fh.read().strip()
                        if winrt_text:
                            pages_text = [winrt_text]
                            winrt_ok = True
            except Exception:
                winrt_ok = False

        if not winrt_ok:
            try:
                from rapidocr_onnxruntime import RapidOCR

                ocr = RapidOCR()
                dpi = 120 if total_pages > 40 else 150
                ocr_pages: list[str] = []
                for idx, page in enumerate(doc):
                    if idx == 0 or idx == total_pages - 1 or (idx + 1) % 2 == 0:
                        write_status(
                            status_file,
                            "ocr",
                            f"OCR local (RapidOCR) : page {idx + 1} / {total_pages}",
                            idx + 1,
                            total_pages,
                        )
                    pix = page.get_pixmap(dpi=dpi)
                    img_bytes = pix.tobytes("png")
                    res, _ = ocr(img_bytes)
                    if res:
                        lines = [item[1] for item in res if len(item) >= 2 and item[1]]
                        ocr_pages.append("\n".join(lines))
                    elif pages_text[idx]:
                        ocr_pages.append(pages_text[idx])
                pages_text = ocr_pages
            except ImportError:
                pass
    else:
        # Also OCR isolated scanned pages inside a mixed PDF if RapidOCR is available
        empty_indices = [i for i, t in enumerate(pages_text) if len(t) < 20]
        if empty_indices and len(empty_indices) < total_pages and len(empty_indices) <= 30:
            try:
                from rapidocr_onnxruntime import RapidOCR

                ocr = RapidOCR()
                for pos, idx in enumerate(empty_indices):
                    write_status(
                        status_file,
                        "ocr",
                        f"OCR local (pages scannées) : page {idx + 1} ({pos + 1}/{len(empty_indices)})",
                        pos + 1,
                        len(empty_indices),
                    )
                    pix = doc[idx].get_pixmap(dpi=150)
                    res, _ = ocr(pix.tobytes("png"))
                    if res:
                        pages_text[idx] = "\n".join(
                            item[1] for item in res if len(item) >= 2 and item[1]
                        )
            except Exception:
                pass

    doc.close()
    formatted_pages: list[str] = []
    for idx, t in enumerate(pages_text):
        if t:
            formatted_pages.append(f"[[PAGE {idx + 1}]]\n{t}")
    output = "\n\n".join(formatted_pages)
    sys.stdout.write(output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
