"""
One-off page sets: replacement pages for a special order (e.g. a company
order) that swap in for the normal ones, whatever the gender, edition or
cover color.

A page set lives in the private Supabase Storage bucket "custom-pages":

    custom-pages/
    └── <set name>/            e.g. company
        ├── front_endpaper.pdf  replaces the LEFT half of the hello spread
        │                       (the front endpaper). Either one page,
        │                       213 x 216 mm (210 mm trim + 3 mm bleed on
        │                       the outer edges), or a full 426 x 216 mm
        │                       spread, whose left half is used.
        └── ending.pdf          replaces the WHOLE ending spread (last page
                                + back endpaper), 426 x 216 mm like the
                                normal ending.pdf.

An order uses a set when its page_set column holds the set's name. Both
files are optional per set, but a set with neither is an error, so a typo
in the name can't silently print a normal book.
"""

import os
import re

import fitz

BUCKET = "custom-pages"
FILES = ("front_endpaper.pdf", "ending.pdf")
MM_TO_PT = 72 / 25.4
SIZE_TOLERANCE_MM = 1.5


class PageSetError(ValueError):
    pass


def clean_name(name):
    name = (name or "").strip().lower()
    if not name:
        return None
    if not re.fullmatch(r"[a-z0-9_-]{1,40}", name):
        raise PageSetError(f"page set name '{name}' must be latin letters, digits, - or _")
    return name


def fetch(name, supabase_url, service_key, dest_dir):
    """Downloads the set's files into dest_dir. Returns {"front_endpaper": path,
    "ending": path}, only for the files that exist."""
    import requests

    name = clean_name(name)
    if not name:
        return {}
    if not supabase_url or not service_key:
        raise RuntimeError("SUPABASE_URL / SUPABASE_SERVICE_KEY env vars are not set")
    os.makedirs(dest_dir, exist_ok=True)
    found = {}
    for filename in FILES:
        r = requests.get(
            f"{supabase_url}/storage/v1/object/{BUCKET}/{name}/{filename}",
            headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"},
            timeout=60,
        )
        if r.status_code in (400, 404):
            continue
        r.raise_for_status()
        path = os.path.join(dest_dir, f"pageset_{filename}")
        with open(path, "wb") as f:
            f.write(r.content)
        found[filename[:-4]] = path
    if not found:
        raise PageSetError(f"page set '{name}' has no files in Storage ({BUCKET}/{name}/: "
                           f"expected {' and/or '.join(FILES)})")
    print(f"[page set] '{name}': using {', '.join(sorted(found))}")
    return found


def _size_mm(page):
    return page.rect.width / MM_TO_PT, page.rect.height / MM_TO_PT


def _close(a, b):
    return abs(a - b) <= SIZE_TOLERANCE_MM


def check_ending(path, spread_rect):
    doc = fitz.open(path)
    w, h = _size_mm(doc[0])
    doc.close()
    sw, sh = spread_rect.width / MM_TO_PT, spread_rect.height / MM_TO_PT
    if not (_close(w, sw) and _close(h, sh)):
        raise PageSetError(f"ending.pdf is {w:.1f} x {h:.1f} mm; it must be a full spread, "
                           f"{sw:.0f} x {sh:.0f} mm")


def apply_front_endpaper(hello_pdf, endpaper_pdf):
    """Draws the endpaper over the left half of the hello spread, in place.
    The right half (with the "Сайн уу, <name>!" greeting) is untouched."""
    doc = fitz.open(hello_pdf)
    page = doc[0]
    spread = page.rect
    left = fitz.Rect(spread.x0, spread.y0, spread.x0 + spread.width / 2, spread.y1)

    src = fitz.open(endpaper_pdf)
    w, h = _size_mm(src[0])
    sw, sh = spread.width / MM_TO_PT, spread.height / MM_TO_PT
    if not _close(h, sh):
        raise PageSetError(f"front_endpaper.pdf is {h:.1f} mm tall; it must be {sh:.0f} mm")
    if _close(w, sw):
        clip = fitz.Rect(0, 0, src[0].rect.width / 2, src[0].rect.height)   # full spread: take left half
    elif _close(w, sw / 2):
        clip = None                                                          # already one page
    else:
        raise PageSetError(f"front_endpaper.pdf is {w:.1f} mm wide; it must be one page "
                           f"({sw / 2:.0f} mm) or a full spread ({sw:.0f} mm)")

    # white first, so nothing of the normal endpaper can show through any
    # transparent part of the new art
    page.draw_rect(left, color=None, fill=(1, 1, 1), overlay=True)
    page.show_pdf_page(left, src, 0, clip=clip, keep_proportion=False, overlay=True)
    src.close()
    tmp = hello_pdf + ".tmp.pdf"
    doc.save(tmp)
    doc.close()
    os.replace(tmp, hello_pdf)
