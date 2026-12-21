# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow>=11", "python-docx>=1.1", "python-pptx>=1.0", "openpyxl>=3.1", "fpdf2>=2.8"]
# ///
"""Builds the file benchmark's corpus in scripts/bench-files/.corpus (git-ignored): the kinds of file
a school shares, at the sizes phones and teachers really make them. Fetches CC0/CC-BY sources once,
generates the rest with fixed seeds. Needs uv, ffmpeg and network. Run: uv run scripts/bench-files/corpus.py"""

import random
import subprocess
import sys
import time
import urllib.error
import urllib.request
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).parent / ".corpus"
UA = {"User-Agent": "school-os-bench/1.0"}
COMMONS = "https://upload.wikimedia.org/wikipedia/commons/"
# CC0 photos from Wikimedia Commons. The first is a 12 MP phone photo (4032x3024).
PHOTOS = [
    "f/f8/1998_Pontiac_Grand_Prix%2C_front_left%2C_4-5-2021.jpg",
    "1/1c/%21941_Lincoln_Continental_Coupe%2C_Series_57_-_Automobile_Driving_Museum_-_El_Segundo%2C_CA_-_DSC01970.jpg",
    "9/9c/%21Defurovy_La%C5%BEany_-_n%C3%A1m%C4%9Bst%C3%AD.jpg",
    "1/1f/%21_Russisch-Orthodoxe_Kirche_%28Dresden%29_Zwiebelt%C3%BCrme.JPG",
]
# Big Buck Bunny (CC BY 3.0, Blender Foundation), Commons' 1080p transcode.
VIDEO = (
    COMMONS
    + "transcoded/c/c0/Big_Buck_Bunny_4K.webm/Big_Buck_Bunny_4K.webm.1080p.vp9.webm"
)
WORDS = (
    "the student reads each passage and answers the questions below using full sentences "
    "explain your reasoning with evidence from the text and show every step of your working "
    "homework is due on thursday bring your notebook and a pencil to class"
).split()


def fetch(path: str) -> bytes:
    cache = OUT / ".src" / path.rsplit("/", 1)[1]
    if not cache.exists():
        cache.parent.mkdir(parents=True, exist_ok=True)
        for attempt in range(6):  # Commons answers 429 to quick repeats
            try:
                with urllib.request.urlopen(
                    urllib.request.Request(COMMONS + path, headers=UA)
                ) as r:
                    cache.write_bytes(r.read())
                break
            except urllib.error.HTTPError as e:
                if e.code != 429 or attempt == 5:
                    raise
                time.sleep(15 * (attempt + 1))
    return cache.read_bytes()


def prose(rng: random.Random, sentences: int) -> str:
    return " ".join(
        " ".join(rng.choices(WORDS, k=rng.randint(8, 18))).capitalize() + "."
        for _ in range(sentences)
    )


def font(size: int):
    for name in ("arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


def scanned_pdf(rng: random.Random) -> bytes:
    """Three letter pages scanned at 300 dpi in colour, as a phone scanner app saves them."""
    pages = []
    for _ in range(3):
        page = Image.new("RGB", (2550, 3300), (246, 244, 236))
        draw = ImageDraw.Draw(page)
        y = 250
        while y < 3000:
            draw.text((220, y), prose(rng, 1)[:90], fill=(30, 30, 40), font=font(42))
            y += 70
        page = page.rotate(rng.uniform(-1.2, 1.2), fillcolor=(90, 90, 90)).filter(
            ImageFilter.GaussianBlur(0.8)
        )
        noise = Image.effect_noise(page.size, 18).convert("RGB")
        pages.append(Image.blend(page, noise, 0.06))
    buf = BytesIO()
    pages[0].save(
        buf, "PDF", save_all=True, append_images=pages[1:], resolution=300, quality=85
    )
    return buf.getvalue()


def text_pdf(rng: random.Random, photo: bytes) -> bytes:
    from fpdf import FPDF

    pdf = FPDF()
    for i in range(5):
        pdf.add_page()
        pdf.set_font("helvetica", size=11)
        if i == 0:
            pdf.image(BytesIO(photo), w=120)
        pdf.multi_cell(0, 6, prose(rng, 25))
    return bytes(pdf.output())


def docx(rng: random.Random, photos: list[bytes]) -> bytes:
    from docx import Document
    from docx.shared import Inches

    doc = Document()
    doc.add_heading("Unit 4 worksheet", 1)
    for photo in photos[:2]:  # pasted straight from a phone, full size
        doc.add_paragraph(prose(rng, 12))
        doc.add_picture(BytesIO(photo), width=Inches(5))
    doc.add_paragraph(prose(rng, 30))
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def pptx(rng: random.Random, photos: list[bytes]) -> bytes:
    from pptx import Presentation
    from pptx.util import Inches

    deck = Presentation()
    for i in range(12):
        slide = deck.slides.add_slide(deck.slide_layouts[5])
        slide.shapes.title.text = f"Lesson slide {i + 1}"
        if i % 3 != 2:  # two of every three slides carry a full-size photo
            slide.shapes.add_picture(
                BytesIO(photos[i % len(photos)]),
                Inches(1),
                Inches(1.6),
                width=Inches(8),
            )
        else:
            slide.shapes.add_textbox(
                Inches(1), Inches(1.6), Inches(8), Inches(4)
            ).text_frame.text = prose(rng, 6)
    buf = BytesIO()
    deck.save(buf)
    return buf.getvalue()


def xlsx(rng: random.Random) -> bytes:
    from openpyxl import Workbook

    book = Workbook()
    sheet = book.active
    sheet.append(["Student"] + [f"Assignment {n}" for n in range(1, 41)])
    for s in range(30):
        sheet.append(
            [f"Student {s + 1:02}"] + [rng.randint(55, 100) for _ in range(40)]
        )
    buf = BytesIO()
    book.save(buf)
    return buf.getvalue()


def screenshot() -> bytes:
    """A phone screenshot of a public web page, as families send them."""
    target = OUT / ".src" / "screenshot.png"
    if not target.exists():
        subprocess.run(
            [
                "pnpm",
                "--filter",
                "@school-os/web",
                "exec",
                "playwright",
                "screenshot",
                "--device=iPhone 13",
                "https://en.wikipedia.org/wiki/School",
                str(target),
            ],
            check=True,
            shell=sys.platform == "win32",
        )
    return target.read_bytes()


def video() -> None:
    """30 s of 1080p at 17 Mb/s H.264, about what a phone records."""
    target = OUT / "video-1080p-30s.mp4"
    if not target.exists():
        subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-user_agent",
                UA["User-Agent"],
                "-y",
                "-ss",
                "120",
                "-t",
                "30",
                "-i",
                VIDEO,
                "-c:v",
                "libx264",
                "-b:v",
                "17M",
                "-maxrate",
                "17M",
                "-bufsize",
                "34M",
                "-preset",
                "veryfast",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                str(target),
            ],
            check=True,
        )


def main() -> None:
    OUT.mkdir(exist_ok=True)
    rng = random.Random(623)
    photos = [fetch(p) for p in PHOTOS]
    files = {
        "photo-12mp.jpg": photos[0],
        "screenshot-phone.png": screenshot(),
        "worksheet.docx": docx(rng, photos),
        "lesson-slides.pptx": pptx(rng, photos),
        "gradebook.xlsx": xlsx(rng),
        "scanned-letter.pdf": scanned_pdf(rng),
        "reading-text.pdf": text_pdf(rng, photos[2]),
    }
    for name, data in files.items():
        (OUT / name).write_bytes(data)
    video()
    for f in sorted(p for p in OUT.iterdir() if p.is_file()):
        print(f"{f.stat().st_size:>12,}  {f.name}")


if __name__ == "__main__":
    main()
