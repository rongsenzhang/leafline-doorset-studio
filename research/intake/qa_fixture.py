"""Create small independent PDF/XLSX/TXT specimens to exercise actual browser file uploads."""
from pathlib import Path
from datetime import date
from zipfile import ZipFile, ZIP_DEFLATED
from xml.sax.saxutils import escape
import sys


def make_pdf(filename, pages=None):
    objects = []
    def obj(value):
        objects.append(value.encode("ascii"))
        return len(objects)
    obj("<< /Type /Catalog /Pages 2 0 R >>")
    obj("<< /Type /Pages /Count 2 /Kids [3 0 R 5 0 R] >>")
    for i, (level, marks) in enumerate(pages or [("Lower", ["D07", "D07", "D08"]), ("Upper", ["D07"])]):
        user_unit="/UserUnit 2 " if i else ""
        obj(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 240] {user_unit}/Resources << /Font << /F1 7 0 R >> >> /Contents {4+2*i} 0 R >>")
        content = "BT /F1 13 Tf\n" + "".join(
            f"1 0 0 1 32 {208-25*j} Tm ({label}) Tj\n"
            for j,label in enumerate(["Project: Rook","Level: "+level,*marks])) + "ET\n"
        obj(f"<< /Length {len(content)} >>\nstream\n{content}endstream")
    obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    result=bytearray(b"%PDF-1.6\n"); offsets=[0]
    for i, blob in enumerate(objects,1):
        offsets.append(len(result)); result.extend(str(i).encode()+b" 0 obj\n"+blob+b"\nendobj\n")
    start=len(result)
    result.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for n in offsets[1:]: result.extend(f"{n:010} 00000 n \n".encode())
    result.extend(f"trailer\n<< /Root 1 0 R /Size {len(offsets)} >>\nstartxref\n{start}\n%%EOF".encode())
    filename.write_bytes(result)


def make_workbook(filename, marks=None):
    main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    rels = 'http://schemas.openxmlformats.org/package/2006/relationships'
    with ZipFile(filename,"w",ZIP_DEFLATED) as archive:
        archive.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+''.join(f'<Override PartName="/xl/worksheets/s{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in (1,2))+'</Types>')
        archive.writestr('_rels/.rels',f'<Relationships xmlns="{rels}"><Relationship Id="r1" Type="{office}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        archive.writestr('xl/workbook.xml',f'<workbook xmlns="{main}" xmlns:r="{office}"><sheets><sheet name="Tender 07" sheetId="1" r:id="a"/><sheet name="Change AA" sheetId="2" r:id="b"/></sheets></workbook>')
        archive.writestr('xl/_rels/workbook.xml.rels',f'<Relationships xmlns="{rels}"><Relationship Id="a" Type="{office}/worksheet" Target="worksheets/s1.xml"/><Relationship Id="b" Type="{office}/worksheet" Target="worksheets/s2.xml"/></Relationships>')
        for i in (1,2):
            serial=(date(2027,2,18)-date(1899,12,30)).days
            details=["Sa",10,"Complete doorset","Clear glass","VP1","HS-01","RH",serial]
            ground=["Rook","Lower","D07",1,"FD30S",35,926,2040,"Paint","REF",*details]
            upper=["Rook","Upper","D07",1,"FD30S" if i==1 else "FD60S",35,926,2040,"Paint","REF",*details]
            data=[["Project","Level","Mark","Quantity","Fire","Acoustic","Width","Height","Finish","Evidence",
                   "Smoke rating","Wall thickness (cm)","Scope of supply","Glazing type","Vision panel","Hardware set","Handing","Requested delivery date"],ground,upper]
            if marks:
                data = [data[0]]
                for level, label in marks:
                    row = ground.copy()
                    row[1:3] = [level, label]
                    if label == "L1-04" and i == 2:
                        row[4] = "FD60S"
                    data.append(row)
            xml_rows=[]
            for n,row in enumerate(data,1):
                cells=''.join(f'<c r="{chr(65+c)}{n}"><v>{val}</v></c>' if isinstance(val,int) else
                              f'<c r="{chr(65+c)}{n}" t="inlineStr"><is><t>{escape(str(val))}</t></is></c>' for c,val in enumerate(row))
                xml_rows.append(f'<row r="{n}">{cells}</row>')
            archive.writestr(f'xl/worksheets/s{i}.xml',f'<worksheet xmlns="{main}"><sheetData>'+''.join(xml_rows)+'</sheetData></worksheet>')


def mixed_marks(dest):
    # Duplicate text outside the registered floor and unlisted dimensions are decoys.
    pages = [("Lower", ["G01", "01.12", "101A", "950", "113.A"]),
             ("Upper", ["L1-04", "113.A", "G01", "2600"])]
    marks = [("Lower", "G01"), ("Lower", "01.12"), ("Lower", "101A"),
             ("Upper", "L1-04"), ("Upper", "113.A")]
    make_pdf(dest/"labels.pdf", pages)
    make_workbook(dest/"marks.xlsx", marks)
    lines = ["Project: Rook"]
    for level, label in marks:
        rating = "FD60S" if label == "L1-04" else "FD30S"
        lines.extend(["Level: "+level,
            f"{label}: Fire {rating}; acoustic 35 dB; width 926 mm; height 2040 mm; finish Paint; evidence REF"
            "; smoke rating Sa; wall thickness 0.1 m; supply scope Complete doorset; glazing Clear glass"
            "; vision panel VP1; hardware set HS-01; handing right hand; requested delivery date 18/02/2027."])
    (dest/"clauses.txt").write_text("\n".join(lines)+"\n", encoding="utf-8")


def main():
    dest=Path(sys.argv[1]);dest.mkdir(exist_ok=True,parents=True)
    mixed_marks(dest)
    make_pdf(dest/'rook.pdf');make_workbook(dest/'rook.xlsx')
    remainder=("; acoustic 35 dB; width 926 mm; height 2040 mm; finish Paint; evidence REF"
               "; smoke rating S a; wall thickness 0.1 m; glazing Clear glass; vision panel VP1; hardware set HS-01"
               "; handing right hand; requested delivery date 18/02/2027")
    (dest/'rook.txt').write_text("Project: Rook\nLevel: Lower\nD07: Fire FD30S"+remainder+
        "\nLevel: Upper\nD07: Fire FD60S"+remainder+"; supply scope Complete doorset.\nGeneral delivery date still unresolved.\n")


if __name__ == "__main__":
    main()
