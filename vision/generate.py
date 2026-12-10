"""Generate original architectural test drawings. Requires Python 3 and Pillow."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "vision" / "fixtures"
SCALE = 2
INK = 38
MID = 100
LIGHT = 174


def font(size):
    for name in ("DejaVuSans.ttf", "Arial.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf"):
        try:
            return ImageFont.truetype(name, size * SCALE)
        except OSError:
            continue
    return ImageFont.load_default(size=size * SCALE)


class Drawing:
    def __init__(self, size):
        self.size = size
        self.image = Image.new("L", tuple(x * SCALE for x in size), 255)
        self.pen = ImageDraw.Draw(self.image)
        self.truth = []

    def line(self, xy, width=1.5, ink=INK):
        self.pen.line(tuple(round(v * SCALE) for v in xy), fill=ink, width=round(width * SCALE))

    def box(self, xy, width=1.2, ink=MID):
        self.pen.rectangle(tuple(round(v * SCALE) for v in xy), outline=ink, width=round(width * SCALE))

    def text(self, x, y, value, size=11, ink=MID, anchor="la"):
        self.pen.text((x * SCALE, y * SCALE), value, font=font(size), fill=ink, anchor=anchor)

    def swing(self, hinge, radius, signs, leaf="vertical", label=None, occluded=False):
        x, y = hinge
        sx, sy = signs
        r = radius
        bounds = tuple(v * SCALE for v in (x-r, y-r, x+r, y+r))
        start = {(1,1):0, (-1,1):90, (-1,-1):180, (1,-1):270}[signs]
        end = start + (45 if occluded else 90)
        self.pen.arc(bounds, start, end, fill=INK, width=3)
        tip = (x, y+sy*r) if leaf == "vertical" else (x+sx*r,y)
        self.line((*hinge, *tip), width=2)
        self.truth.append({"x":x+sx*r/2, "y":y+sy*r/2, "radius":r, "id":label})

    def save(self, path):
        self.image.resize(self.size, Image.Resampling.LANCZOS).save(path, optimize=True)


def draw_sample(d):
    d.text(38,16,"WEST WING  /  GROUND FLOOR",16,INK)
    d.text(880,20,"ENQUIRY DRAWING    W-101    REV B",11,MID,"ra")
    d.line((38,46,880,46),1,LIGHT)
    left,right,top,bottom=82,839,85,375
    d.box((left,top,right,bottom),5,INK)
    for y,sign,doors in [(202,-1,[(247,1),(662,-1)]),(256,1,[(287,-1),(622,1)])]:
        for dy in (-2,2):
            pos=left
            for x,s in doors:
                lo,hi=sorted((x,x+s*33))
                d.line((pos,y+dy,lo-2,y+dy),1.6)
                pos=hi+2
            d.line((pos,y+dy,right,y+dy),1.6)
        for x,s in doors:
            i=len(d.truth)+1
            d.swing((x,y),33,(s,sign),label=f"D0{i}")
            d.text(x+s*16,y-sign*8,f"D0{i}",10,INK,"ma" if sign<0 else "md")
    for y1,y2 in [(top,201),(257,bottom)]:
        d.line((459,y1,459,y2),4)
    for x,y,name in [(264,120,"MEETING ROOM"),(650,120,"CONSULTATION ROOM"),(264,322,"QUIET ROOM"),(650,322,"STORE")]:
        d.text(x,y,name,14,INK,"ma")
    d.text(457,224,"WEST WING CORRIDOR",11,MID,"ma")
    for x in [131,337,534,740]:
        for y in [top,bottom]:
            d.line((x,y,x+54,y),7,255)
            d.box((x,y-2,x+54,y+2),1,MID)
    for x in (left,459,right):
        d.line((x,390,x,408),1,LIGHT)
        d.line((x-3,405,x+3,399),1,MID)
    d.line((left-5,402,right+5,402),1,LIGHT)
    d.text(38,441,"SCHEMATIC   /   DOOR MARKS D01–D04",10,MID)
    d.text(880,441,"ORIGINAL DEMONSTRATION DRAWING   •   NOT TO SCALE",10,MID,"ra")


def sample():
    d=Drawing((920,480))
    draw_sample(d)
    d.save(ROOT/"site/sample/plan.png")
    return d.truth


def fixture(name, marks, clutter=False, diagonals=False):
    d=Drawing((480,300))
    d.box((14,17,466,281),2)
    d.text(24,24,"TEST DRAWING   /   "+name.upper(),10)
    for index,(x,y,r,sx,sy,leaf,occluded) in enumerate(marks):
        d.swing((x,y),r,(sx,sy),leaf=leaf,occluded=occluded)
        if leaf == "vertical":
            d.line((x-20*sx,y,x,y),3)
            d.line((x+sx*r,y,x+sx*(r+21),y),3)
        else:
            d.line((x,y-20*sy,x,y),3)
            d.line((x,y+sy*r,x,y+sy*(r+21)),3)
        d.text(x+sx*r/2,y-sy*(r+6),f"A{index+1}",9,anchor="ma")
    if clutter:
        for x,y in [(48,166),(213,86),(364,194),(190,211)]:
            d.box((x,y,x+33,y+22),1.5,INK)
            d.line((x+4,y+7,x+29,y+7),1,INK)
            d.text(x,y+28,"R / 24",9)
        d.line((29,263,445,263),1.5)
    if diagonals:
        for x in range(70,140,9):
            d.line((x,195,x+32,227),1.1)
        d.text(214,147,"GLAZED SCREEN",11)
    d.save(OUT/(name+".png"))
    return {"image":name+".png","truth":d.truth}


if __name__=="__main__":
    OUT.mkdir(exist_ok=True)
    (ROOT/"site/sample").mkdir(parents=True,exist_ok=True)
    anchors=sample()
    fixtures=[
        fixture("orthogonal",[(72,109,23,1,-1,"vertical",False),(180,110,28,-1,1,"horizontal",False),(300,178,35,1,1,"vertical",False),(410,205,31,-1,-1,"horizontal",False)]),
        fixture("annotated",[(106,107,27,-1,-1,"vertical",False),(277,102,30,1,-1,"horizontal",False),(354,176,36,-1,1,"vertical",False)],True,True),
        fixture("scale-range",[(78,102,17,1,1,"vertical",False),(171,114,20,-1,-1,"horizontal",False),(269,145,40,1,-1,"vertical",False),(402,209,54,-1,-1,"horizontal",False)],False,True),
        fixture("partial-arcs",[(87,101,29,1,-1,"vertical",True),(224,109,32,-1,1,"horizontal",False),(346,199,28,1,1,"vertical",True)],True),
        fixture("no-doors",[],True,True),
    ]
    (OUT/"annotations.json").write_text(json.dumps({"sample":anchors,"heldOut":fixtures},indent=2)+"\n")
