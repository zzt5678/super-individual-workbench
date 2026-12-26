"""Release tests only. Make three synthetic drawing pages, without client assets."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
import sys

out = Path(__file__).resolve().parents[2]/'studio'/'程序'/'src'/'agent'/'samples'
out.mkdir(exist_ok=True)
W,H=842,595
ink='#203833'; accent='#A0523A'; light='#91A39D'; paper='#F9F8F4'
def make(file,items):
    c=canvas.Canvas(str(out/file),pagesize=(W,H),invariant=True,pageCompression=1)
    c.setAuthor('Studio Workbench');c.setTitle('Field Notes / Test Drawings')
    def text(x,y,s,size=11,col=ink,bold=False):
        c.setFillColor(HexColor(col));c.setFont('Helvetica-Bold' if bold else 'Helvetica',size);c.drawString(x,y,s)
    def line(x,y,x2,y2,w=.65,col=light):
        c.setStrokeColor(HexColor(col));c.setLineWidth(w);c.line(x,y,x2,y2)
    def rect(x,y,w,h,col=ink,sw=1):
        c.setStrokeColor(HexColor(col));c.setLineWidth(sw);c.rect(x,y,w,h)
    for i,(tag,room,label,kind) in enumerate(items,1):
        c.setFillColor(HexColor(paper));c.rect(0,0,W,H,fill=1,stroke=0)
        rect(34,32,774,531,light)
        text(54,533,'FIELD NOTES   /   '+label,13,ink,True)
        text(601,533,'SYNTHETIC REVIEW SHEET',11,accent,True)
        line(34,514,808,514)
        for n in range(11):
            y=147+n*32;line(86,y,760,y,.3,'#DAE0DC')
        for n in range(22):
            x=87+n*32;line(x,147,x,467,.3,'#DAE0DC')
        x0=157;y0=190
        if kind==0:
            rect(x0,y0,528,218,ink,3.2)
            for length in (167,335):
                line(x0+length,y0,x0+length,y0+85,2.2,ink)
                line(x0+length,y0+124,x0+length,y0+218,2.2,ink)
            for x in (172,362,530):
                line(x,408,x+88,408,4.4,accent)
                rect(x+19,281,74,38,light,1.2)
                rect(x+28,257,49,15,light)
                text(x+14,365,'ZONE 0'+str(round(x/174)),10,ink)
        elif kind==1:
            rect(175,193,486,224,ink,2.6)
            rect(191,209,454,192,ink,1.1)
            for n in range(4):
                x=194+n*113;rect(x,212,109,186,ink,1.1)
                line(x+4,215,x+105,395,.5)
                line(x+4,395,x+105,215,.5)
            line(146,180,689,180,2,accent)
            text(567,161,'FINISHED FLOOR',9,accent,True)
        else:
            for n in range(11):
                x=212+n*34; y=184+n*18
                line(x,y,x+34,y,2.4,ink);line(x+34,y,x+34,y+18,2.4,ink)
            line(211,235,584,433,1.6,accent)
            for n in (0,3,6,9):
                x=212+n*34;y=184+n*18;line(x,y,x,y+51,1.3,accent)
            line(165,184,212,184,2.4,ink);line(585,382,675,382,2.4,ink)
        line(34,119,808,119);line(585,119,585,32);line(719,119,719,32)
        text(54,94,'DRAWING TITLE',9,accent,True);text(54,58,room,22,ink,True)
        text(604,94,'SHEET ID',9,accent,True);text(604,58,tag,23,ink,True)
        text(740,94,'PAGE',9,accent,True);text(740,58,f'{i} / {len(items)}',16,ink,True)
        c.showPage()
    c.save()

make('sample-a.pdf',[('A-101','Ground Floor Plan','NORTH COURT',0),('A-103','Window Elevation','NORTH COURT',1)])
make('sample-b.pdf',[('B-202','Stair Section','GARDEN HOUSE',2)])
