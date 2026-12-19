# /// script
# dependencies = ["python-docx", "python-pptx", "openpyxl", "pypdf"]
# ///
"""Independent parsers (not the ones that wrote the files) must open every shrunk document."""
import json, sys
from pathlib import Path
from docx import Document
from openpyxl import load_workbook
from pptx import Presentation
from pypdf import PdfReader

here = Path(sys.argv[1])
names = json.loads((here / "out/names.json").read_text())
for name, stored in names.items():
    p = here / "out/store" / stored
    if p.suffix == ".docx":
        print(name, "opens:", len(Document(p).inline_shapes), "pictures")
    elif p.suffix == ".pptx":
        print(name, "opens:", len(Presentation(p).slides), "slides")
    elif p.suffix == ".xlsx":
        print(name, "opens:", load_workbook(p).active.max_row, "rows")
    elif p.suffix == ".pdf":
        print(name, "opens:", len(PdfReader(p, strict=True).pages), "pages")
