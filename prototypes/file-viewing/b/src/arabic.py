# /// script
# requires-python = ">=3.12"
# dependencies = ["python-docx>=1.1", "python-pptx>=1.0"]
# ///
"""A small Arabic docx and pptx (RTL paragraph, mixed numbers, table, chart) for the fidelity check."""
import sys
from docx import Document
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches

TEXT = "الواجب المنزلي: اقرأ الصفحات 12 إلى 15 ثم أجب عن الأسئلة (school-os)."
out = sys.argv[1]
doc = Document()
for text in ["ورقة عمل الوحدة الرابعة", TEXT]:
    p = doc.add_paragraph()
    p._p.get_or_add_pPr().append(OxmlElement("w:bidi"))
    p.add_run(text)._r.get_or_add_rPr().append(OxmlElement("w:rtl"))
table = doc.add_table(rows=2, cols=3, style="Table Grid")
table._tbl.tblPr.append(OxmlElement("w:bidiVisual"))
for r, row in enumerate([["الطالب", "الدرجة", "ملاحظات"], ["سارة", "95", "ممتاز"]]):
    for c, text in enumerate(row):
        table.cell(r, c).text = text
        table.cell(r, c).paragraphs[0]._p.get_or_add_pPr().append(OxmlElement("w:bidi"))
doc.save(f"{out}/arabic.docx")

deck = Presentation()
slide = deck.slides.add_slide(deck.slide_layouts[5])
slide.shapes.title.text = "درس العلوم"
body = slide.shapes.add_textbox(Inches(0.5), Inches(1.5), Inches(9), Inches(1)).text_frame
body.word_wrap = True
body.text = TEXT
body.paragraphs[0]._p.get_or_add_pPr().set("rtl", "1")
body.paragraphs[0]._p.get_or_add_pPr().set("algn", "r")
grid = slide.shapes.add_table(2, 3, Inches(0.5), Inches(2.8), Inches(9), Inches(1)).table
grid._tbl.tblPr.set("rtl", "1")
for r, row in enumerate([["الطالب", "الدرجة", "ملاحظات"], ["سارة", "95", "ممتاز"]]):
    for c, text in enumerate(row):
        grid.cell(r, c).text = text
data = CategoryChartData()
data.categories = ["الأحد", "الاثنين", "الثلاثاء"]
data.add_series("الحضور", (25, 28, 22))
slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(4.2), Inches(8), Inches(3), data)
deck.save(f"{out}/arabic.pptx")
