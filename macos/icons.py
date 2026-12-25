"""Package AppKit's pre-rendered PNG representations in the macOS icon container."""
from pathlib import Path
import struct
base=Path(__file__).resolve().parent/'build'
def block(tag, data):
    return struct.pack('>4sI',tag.encode(),8+len(data))+data
tiles=[]
for size,one,two in [(16,'icp4','ic11'),(32,'icp5','ic12'),(128,'ic07','ic13'),(256,'ic08','ic14'),(512,'ic09','ic10')]:
    for scale,tag in [('',one),('@2x',two)]:
        image=(base/'Internships.iconset'/f'icon_{size}x{size}{scale}.png').read_bytes()
        tiles.append(block(tag,image))
(base/'Internships.icns').write_bytes(block('icns',b''.join(tiles)))
