from pathlib import Path
from argparse import ArgumentParser
from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel
from PIL import Image, ImageDraw
parser=ArgumentParser()
parser.add_argument("--url",default="https://gaminggenius.my/download/")
parser.add_argument("--output",default="download/install-qr.svg")
parser.add_argument("--png")
args=parser.parse_args()
root=Path(__file__).resolve().parent.parent
url=args.url
if not url.startswith("https://"): raise ValueError("Installation QR requires HTTPS")
qr=QRCode(None,QRErrorCorrectLevel.M);qr.addData(url);qr.make()
n=qr.getModuleCount();size=n+8;rects=[]
image=Image.new("RGB",(size*12,size*12),"white");draw=ImageDraw.Draw(image)
for y in range(n):
 for x in range(n):
  if qr.isDark(y,x):
   rects.append(f'<rect x="{x+4}" y="{y+4}" width="1" height="1"/>')
   draw.rectangle(((x+4)*12,(y+4)*12,(x+5)*12-1,(y+5)*12-1),fill="black")
svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="360" height="360" shape-rendering="crispEdges"><title>{url}</title><rect width="{size}" height="{size}" fill="white"/><g fill="black">{"".join(rects)}</g></svg>'
target=root/args.output;target.parent.mkdir(parents=True,exist_ok=True);target.write_text(svg,encoding="utf-8")
if args.png:
 target=root/args.png;target.parent.mkdir(parents=True,exist_ok=True);image.save(target)
print(f"Generated QR for {url}, {n} modules, 4-module quiet zone.")
