"""Export the West Wing sample geometry to a searchable vector PDF. Requires reportlab."""
from reportlab.pdfgen.canvas import Canvas
from generate import INK, MID, ROOT, draw_sample


class VectorPlan:
    def __init__(self, path):
        self.height = 480
        self.canvas = Canvas(str(path), pagesize=(920, self.height), invariant=True)
        self.canvas.setTitle("West Wing - Ground Floor | W-101 Rev B")
        self.canvas.setAuthor("Leafline | Authored demonstration drawing")
        self.truth = []

    def line(self, xy, width=1.5, ink=INK):
        x1, y1, x2, y2 = xy
        self.canvas.setStrokeGray(ink / 255)
        self.canvas.setLineWidth(width)
        self.canvas.line(x1, self.height - y1, x2, self.height - y2)

    def box(self, xy, width=1.2, ink=MID):
        x1, y1, x2, y2 = xy
        self.canvas.setStrokeGray(ink / 255)
        self.canvas.setLineWidth(width)
        self.canvas.rect(x1, self.height - y2, x2 - x1, y2 - y1)

    def text(self, x, y, value, size=11, ink=MID, anchor="la"):
        self.canvas.setFillGray(ink / 255)
        self.canvas.setFont("Helvetica", size)
        place = {"l": self.canvas.drawString, "m": self.canvas.drawCentredString,
                 "r": self.canvas.drawRightString}[anchor[0]]
        baseline = self.height - y - (size if anchor[1] == "a" else 0)
        place(x, baseline, value)

    def swing(self, hinge, radius, signs, label):
        x, y = hinge
        _, sy = signs
        start = {(1, -1): 0, (-1, -1): 90, (-1, 1): 180, (1, 1): 270}[signs]
        self.canvas.setStrokeGray(INK / 255)
        self.canvas.setLineWidth(1.5)
        self.canvas.arc(x - radius, self.height - y - radius, x + radius,
                        self.height - y + radius, startAng=start, extent=90)
        self.line((x, y, x, y + sy * radius), width=2)
        self.truth.append(label)


if __name__ == "__main__":
    plan = VectorPlan(ROOT / "site/sample/v2/west-wing-w101.pdf")
    draw_sample(plan)
    plan.canvas.showPage()
    plan.canvas.save()
