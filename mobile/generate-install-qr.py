from pathlib import Path
from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel
from PIL import Image, ImageDraw
root=Path(__file__).resolve().parent.parent
url="https://gaminggenius.my/download/"
qr=QRCode(None,QRErrorCorrectLevel.M);qr.addData(url);qr.make()
n=qr.getModuleCount();size=n+8
rects=[]
image=Image.new("RGB",(size*8,size*8),"white");draw=ImageDraw.Draw(image)
for y in range(n):
 for x in range(n):
  if qr.isDark(y,x):
   rects.append(f'<rect x="{x+4}" y="{y+4}" width="1" height="1"/>')
   draw.rectangle(((x+4)*8,(y+4)*8,(x+5)*8-1,(y+5)*8-1),fill="black")
svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="296" height="296" shape-rendering="crispEdges"><title>{url}</title><rect width="{size}" height="{size}" fill="white"/><g fill="black">{"".join(rects)}</g></svg>'
(root/"download/install-qr.svg").write_text(svg,encoding="utf-8")
image.save(root/"mobile/install-qr-preview.png")
print(f"Generated QR for {url}, {n} modules, 4-module quiet zone.")
