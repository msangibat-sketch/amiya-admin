"""
Cover generation for Amiya Publishing hardcover books.

Layout is safe-zone-first: the 207x218mm safe zone, 20mm wrap margin, and
13mm groove are the fixed constants. Panel width (240mm, symmetric front
and back) is derived from those. Only the spine width varies, based on
total page count -- which itself is derived purely from the child's real
letter count (dashes excluded), via the same formula as the URL Generator
/ Page Calculator tool. This means a cover can be generated independently
of the interior book PDF -- it never needs to inspect print_ready.pdf.

Canvas width is NOT fixed -- it grows/shrinks with spine width:
    total_width = 240 + spine_width + 240

The source template PDFs (covers/boy_cover.pdf, covers/girl_cover.pdf)
are built for a 15mm spine (30-36pg bracket). Panel art is sliced out and
copied pixel-for-pixel (just resampled to the true 240mm panel width);
only the spine strip between them is stretched/compressed to the actual
target width. The title and logo are NOT baked into the source templates
-- both are rendered/placed programmatically, centered on each panel's
own safe-zone center, so they stay correctly positioned regardless of
spine width.
"""
import os
import fitz
import uuid
from PIL import Image, ImageDraw, ImageFont

MM_TO_PT = 72 / 25.4
DPI = 300

# --- safe-zone-first constants ---
SAFE_W_MM = 207.0
SAFE_H_MM = 218.0
MARGIN_MM = 20.0
GROOVE_MM = 13.0
PANEL_W_MM = SAFE_W_MM + MARGIN_MM + GROOVE_MM  # 240.0, symmetric both sides
TOTAL_H_MM = SAFE_H_MM + 2 * MARGIN_MM  # 258.0, fixed regardless of page count

# Where the spine sits in the SOURCE template files specifically (used only
# for slicing the source image -- downstream layout uses PANEL_W_MM instead)
SOURCE_SPINE_START_MM = 242.0
SOURCE_SPINE_END_MM = 257.0

# --- title text style ---
FONT_SIZE_PT = 55
TRACKING_1000EM = -7  # Photoshop tracking units: -7/1000 em
STROKE_PX_AT_300DPI = 3
TITLE_TOP_MM = 32.44
LEADING_PT = FONT_SIZE_PT * 1.2  # Photoshop "Auto" leading ~= 120% of size
STROKE_COLOR = {"boy": (249, 170, 140), "girl": (246, 171, 197)}  # f9aa8c / f6abc5

# --- logo ---
LOGO_W_MM = 23.2
LOGO_H_MM = 15.66
LOGO_TOP_MM = 212.55

# --- page count -> spine width ---
# 14 fixed pages (hello, dedication, intro, gathering, farewell, night
# scene, full-name-reveal, etc) + 4 pages per letter (meet + give spread,
# 2 single pages each) + 2. Matches the URL Generator / Page Calculator
# tool exactly; verified against a real order (8 letters -> 48 pages).
def calc_total_pages(n_letters):
    return 14 + n_letters * 4 + 2


SPINE_TABLE_MM = {
    12: 8, 14: 8,
    16: 9, 18: 9,
    20: 12, 22: 12, 24: 12, 26: 12, 28: 12,
    30: 15, 32: 15, 34: 15, 36: 15,
    38: 16.5,
    40: 17,
    42: 17.5, 44: 17.5,
    46: 18,
    48: 18.5, 50: 18.5,
    52: 19, 54: 19,
    56: 20,
    58: 20.5,
    60: 21, 62: 21,
    64: 21.5,
    68: 22.5,  # confirmed by Solo Dec 2026 (13-letter name)
}


def get_spine_width_mm(n_letters):
    # names under MIN_NAME_LETTERS get extra spreads up to that length
    # (see letters.py), so the book is never thinner than that
    from .letters import MIN_NAME_LETTERS
    pages = calc_total_pages(max(n_letters, MIN_NAME_LETTERS))
    if pages in SPINE_TABLE_MM:
        return SPINE_TABLE_MM[pages], pages
    known_pages = sorted(SPINE_TABLE_MM)
    for p in known_pages:
        if p >= pages:
            print(f"[warning] {pages} pages has no exact table entry, using {p}-page bracket instead")
            return SPINE_TABLE_MM[p], pages
    raise ValueError(f"{pages} pages exceeds the spine table's range (max {known_pages[-1]}) -- "
                      f"need the printer's spine width for this bracket")


def draw_title(page, line1, line2, gender, font_path, cx_mm, top_mm, outline=True):
    """
    Draws the title as real vector text directly on the page -- not a
    rasterized PNG. A rasterized title, even supersampled, is still a
    fixed-resolution grid of pixels: zoom in far enough (as happens
    naturally in Acrobat, or on a large print) and the curve edges show
    a visible staircase. Vector text has no such limit -- it stays
    perfectly smooth at any zoom level or print size, because it's math,
    not pixels.

    outline=False (the New Year covers): plain white letters, no colored
    outline.

    fitz.Page.insert_text's render_mode=2 draws fill+stroke together
    natively (a real PDF text rendering mode). border_width is a
    fraction of fontsize, not an absolute unit -- calibrated here so the
    stroke's physical width matches the original 3px-at-300dpi spec
    (0.72pt) regardless of what fontsize is actually used.
    """
    font = fitz.Font(fontfile=font_path)
    fontsize = FONT_SIZE_PT
    tracking = TRACKING_1000EM / 1000 * fontsize
    stroke_color = tuple(c / 255 for c in STROKE_COLOR[gender])
    border_width = (STROKE_PX_AT_300DPI / 300 * 72) / fontsize  # -> physical 0.72pt stroke

    def line_width(line):
        w = sum(font.text_length(ch, fontsize=fontsize) + tracking for ch in line)
        return w - tracking

    def draw_line(line, y_mm):
        w_pt = line_width(line)
        x_pt = cx_mm * MM_TO_PT - w_pt / 2
        y_pt = y_mm * MM_TO_PT
        for ch in line:
            if outline:
                page.insert_text((x_pt, y_pt), ch, fontsize=fontsize, fontfile=font_path,
                                  fontname="lazydog", fill=(1, 1, 1), color=stroke_color,
                                  border_width=border_width, render_mode=2)
            else:
                page.insert_text((x_pt, y_pt), ch, fontsize=fontsize, fontfile=font_path,
                                  fontname="lazydog", color=(1, 1, 1), render_mode=0)
            x_pt += font.text_length(ch, fontsize=fontsize) + tracking

    # insert_text's y is the text BASELINE, not the top -- offset down by
    # the font's ascender so top_mm means the same "top of the glyphs"
    # as the rest of this file's mm-from-top convention.
    ascender_mm = font.ascender * fontsize / MM_TO_PT
    leading_mm = LEADING_PT / MM_TO_PT
    draw_line(line1, top_mm + ascender_mm)
    draw_line(line2, top_mm + ascender_mm + leading_mm)


def build_resized_cover_background(blank_cover_path, spine_width_mm, out_path):
    doc = fitz.open(blank_cover_path)
    page = doc[0]
    pix = page.get_pixmap(matrix=fitz.Matrix(DPI / 72, DPI / 72))
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    doc.close()

    mm_to_px = DPI / 25.4
    spine_x0_px = round(SOURCE_SPINE_START_MM * mm_to_px)
    spine_x1_px = round(SOURCE_SPINE_END_MM * mm_to_px)
    panel_w_px = round(PANEL_W_MM * mm_to_px)

    back_panel = img.crop((0, 0, spine_x0_px, img.height)).resize((panel_w_px, img.height), Image.LANCZOS)
    spine_strip = img.crop((spine_x0_px, 0, spine_x1_px, img.height))
    front_panel = img.crop((spine_x1_px, 0, img.width, img.height)).resize((panel_w_px, img.height), Image.LANCZOS)

    target_spine_px = round(spine_width_mm * mm_to_px)
    spine_resized = spine_strip.resize((target_spine_px, img.height), Image.LANCZOS)

    total_w_px = panel_w_px * 2 + target_spine_px
    canvas = Image.new("RGB", (total_w_px, img.height))
    canvas.paste(back_panel, (0, 0))
    canvas.paste(spine_resized, (panel_w_px, 0))
    canvas.paste(front_panel, (panel_w_px + target_spine_px, 0))
    canvas.save(out_path)
    return canvas.size


_template_cache = {}


def _cover_template_image(path, source_dpi):
    """The blank cover rendered to an image. Low-resolution renders (the
    website preview) are kept in memory, since they don't depend on the
    name; the 300 dpi render for real books is not cached (too large)."""
    key = (path, source_dpi)
    if key in _template_cache:
        return _template_cache[key].copy()
    src_doc = fitz.open(path)
    pix = src_doc[0].get_pixmap(matrix=fitz.Matrix(source_dpi / 72, source_dpi / 72))
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    src_doc.close()
    if source_dpi < DPI:
        _template_cache[key] = img.copy()
    return img


def build_digital_cover_page(child_name, gender, asset_root, target_w_mm, target_h_mm, out_path, dpi=150,
                             source_dpi=DPI, title_outline=True):
    """
    Builds a single flat cover page for the DIGITAL reader (Heyzine) --
    just the front panel of the print cover, with no spine/back
    panel/groove needed (a flipbook's first page just IS the cover).
    Resized to match the digital reader's other page dimensions exactly,
    so it flips cleanly alongside them rather than looking like an oddly
    sized inserted page.
    """
    import io

    blank_cover_path = os.path.join(asset_root, "covers", f"{gender}_cover.pdf")
    font_path = os.path.join(asset_root, "fonts", "Lazydog-Regular.ttf")
    logo_path = os.path.join(asset_root, "covers", "logo.png")

    # crop just the front panel from the source template, at native size
    # source_dpi: the website preview passes a low value for speed; the
    # real book keeps the full 300.
    img = _cover_template_image(blank_cover_path, source_dpi)

    mm_to_px = source_dpi / 25.4
    spine_x1_px = round(SOURCE_SPINE_END_MM * mm_to_px)
    panel_w_px = round(PANEL_W_MM * mm_to_px)
    front_panel = img.crop((spine_x1_px, 0, img.width, img.height)).resize((panel_w_px, img.height), Image.LANCZOS)
    front_panel_png = f"/tmp/_digital_cover_panel_{uuid.uuid4().hex}.png"   # unique: covers can build at the same time
    front_panel.save(front_panel_png)

    # build at native panel size (240x258mm) with vector title + logo --
    # same positioning as the print cover's front panel, just starting at
    # x=0 since there's no back panel/spine to its left here
    front_safe_cx_mm = GROOVE_MM + SAFE_W_MM / 2

    native_doc = fitz.open()
    native_page = native_doc.new_page(width=PANEL_W_MM * MM_TO_PT, height=TOTAL_H_MM * MM_TO_PT)
    native_page.insert_image(native_page.rect, filename=front_panel_png)
    os.remove(front_panel_png)
    draw_title(native_page, "МИНИЙ НЭР", child_name.upper(), gender, font_path,
               cx_mm=front_safe_cx_mm, top_mm=TITLE_TOP_MM, outline=title_outline)
    lx0_mm = front_safe_cx_mm - LOGO_W_MM / 2
    ly0_mm = LOGO_TOP_MM
    lrect = fitz.Rect(lx0_mm * MM_TO_PT, ly0_mm * MM_TO_PT,
                       (lx0_mm + LOGO_W_MM) * MM_TO_PT, (ly0_mm + LOGO_H_MM) * MM_TO_PT)
    native_page.insert_image(lrect, filename=logo_path)

    # Rasterize at 2x the target resolution then downscale -- same
    # supersampling approach used to keep the vector title crisp when it
    # necessarily ends up embedded as a raster JPEG here (unlike the
    # print cover, this page needs a non-uniform resize to match the
    # digital reader's page dimensions, which vector content alone can't
    # do cleanly).
    #
    # Clipped to just the safe zone (207x218mm), not the full 240x258mm
    # panel -- the panel's extra 20mm margin exists only so the print
    # cover can physically wrap around the hardcover board, and the
    # groove is only meaningful next to a spine. Neither means anything
    # on a screen; including them just showed as excess empty space
    # around the title/logo/illustration instead of a cover that fills
    # the frame the way a real book cover does.
    safe_zone_x0_mm = GROOVE_MM
    safe_zone_y0_mm = MARGIN_MM
    clip_rect = fitz.Rect(
        safe_zone_x0_mm * MM_TO_PT, safe_zone_y0_mm * MM_TO_PT,
        (safe_zone_x0_mm + SAFE_W_MM) * MM_TO_PT, (safe_zone_y0_mm + SAFE_H_MM) * MM_TO_PT,
    )

    render_scale = 2
    target_w_px = round(target_w_mm / 25.4 * dpi)
    target_h_px = round(target_h_mm / 25.4 * dpi)
    pix = native_page.get_pixmap(clip=clip_rect, matrix=fitz.Matrix(dpi / 72 * render_scale, dpi / 72 * render_scale))
    native_doc.close()
    raw_img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    final_img = raw_img.resize((target_w_px, target_h_px), Image.LANCZOS)

    buf = io.BytesIO()
    final_img.save(buf, format="JPEG", quality=90)
    jpeg_bytes = buf.getvalue()

    out_doc = fitz.open()
    out_page = out_doc.new_page(width=target_w_mm * MM_TO_PT, height=target_h_mm * MM_TO_PT)
    out_page.insert_image(out_page.rect, stream=jpeg_bytes)
    out_doc.save(out_path)
    out_doc.close()
    return out_path


def build_cover(child_name, gender, asset_root, out_path, title_outline=True):
    n_letters = len(child_name.replace("-", ""))
    spine_width_mm, total_pages = get_spine_width_mm(n_letters)

    blank_cover_path = os.path.join(asset_root, "covers", f"{gender}_cover.pdf")
    font_path = os.path.join(asset_root, "fonts", "Lazydog-Regular.ttf")
    logo_path = os.path.join(asset_root, "covers", "logo.png")

    resized_bg_png = f"/tmp/_cover_bg_resized_{uuid.uuid4().hex}.png"   # unique: covers can build at the same time
    total_w_px, total_h_px = build_resized_cover_background(blank_cover_path, spine_width_mm, resized_bg_png)
    total_w_mm = total_w_px / DPI * 25.4
    total_h_mm = total_h_px / DPI * 25.4

    front_panel_x0_mm = PANEL_W_MM + spine_width_mm
    front_safe_cx_mm = front_panel_x0_mm + GROOVE_MM + SAFE_W_MM / 2
    back_safe_cx_mm = MARGIN_MM + SAFE_W_MM / 2

    doc = fitz.open()
    page = doc.new_page(width=total_w_mm * MM_TO_PT, height=total_h_mm * MM_TO_PT)
    page.insert_image(page.rect, filename=resized_bg_png)
    os.remove(resized_bg_png)

    draw_title(page, "МИНИЙ НЭР", child_name.upper(), gender, font_path,
               cx_mm=front_safe_cx_mm, top_mm=TITLE_TOP_MM, outline=title_outline)

    for cx_mm in (back_safe_cx_mm, front_safe_cx_mm):
        lx0_mm = cx_mm - LOGO_W_MM / 2
        ly0_mm = LOGO_TOP_MM
        lrect = fitz.Rect(lx0_mm * MM_TO_PT, ly0_mm * MM_TO_PT,
                           (lx0_mm + LOGO_W_MM) * MM_TO_PT, (ly0_mm + LOGO_H_MM) * MM_TO_PT)
        page.insert_image(lrect, filename=logo_path)

    doc.save(out_path)
    doc.close()
    print(f"Saved {out_path}  {n_letters} letters -> {total_pages} pages -> spine={spine_width_mm}mm  "
          f"total={total_w_mm:.2f}x{total_h_mm:.2f}mm")
    return out_path
