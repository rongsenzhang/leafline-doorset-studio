"""Decode an authored benchmark PNG to opaque 8-bit greyscale for the JS detector."""
import struct
import sys
from PIL import Image
with Image.open(sys.argv[1]) as image:
    image = image.convert("L")
    sys.stdout.buffer.write(struct.pack(">II", *image.size) + image.tobytes())
