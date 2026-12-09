from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent
logo = Image.open(root / 'assets/gg-logo.png').convert('RGBA')
out = root / 'mobile/icons'
out.mkdir(parents=True, exist_ok=True)
for name, size, fraction in [('icon-192.png',192,.78),('icon-512.png',512,.78),('maskable-512.png',512,.58),('apple-touch-icon.png',180,.78)]:
    canvas=Image.new('RGBA',(size,size),'#090a0d')
    art=logo.copy()
    art.thumbnail((round(size*fraction),round(size*fraction)),Image.Resampling.LANCZOS)
    canvas.alpha_composite(art,((size-art.width)//2,(size-art.height)//2))
    canvas.convert('RGB').save(out/name)
target=root/'android/app/src/main/res/drawable'
target.mkdir(parents=True,exist_ok=True)
Image.open(out/'icon-512.png').save(target/'gg_logo.png')
print('Official logo resized with padding; original pixels/aspect preserved, no generated artwork.')
