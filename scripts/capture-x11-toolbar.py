"""Capture the right side of a disposable headed Chrome window at toolbar scale."""
import ctypes as c
import struct
import sys
import zlib
from pathlib import Path

x11 = c.CDLL("libX11.so.6")


def bind(name, result, *args):
    function = getattr(x11, name)
    function.restype = result
    function.argtypes = args
    return function


open_display = bind("XOpenDisplay", c.c_void_p, c.c_char_p)
root_window = bind("XDefaultRootWindow", c.c_ulong, c.c_void_p)
get_image = bind("XGetImage", c.c_void_p, c.c_void_p, c.c_ulong, c.c_int, c.c_int,
                 c.c_uint, c.c_uint, c.c_ulong, c.c_int)
get_pixel = bind("XGetPixel", c.c_ulong, c.c_void_p, c.c_int, c.c_int)
destroy_image = bind("XDestroyImage", c.c_int, c.c_void_p)
close_display = bind("XCloseDisplay", c.c_int, c.c_void_p)

display = open_display(None)
if not display:
    raise RuntimeError("No Xvfb display for the headed Chrome test")
x, y, width, height = map(int, sys.argv[2:]) if len(sys.argv) > 2 else (820, 0, 460, 96)
image = get_image(display, root_window(display), x, y, width, height, 0xFFFFFF, 2)
if not image:
    close_display(display)
    raise RuntimeError("X11 could not capture the Chrome toolbar")
rows = bytearray()
try:
    for y in range(height):
        rows.append(0)
        for x in range(width):
            pixel = get_pixel(image, x, y)
            rows.extend(((pixel >> 16) & 255, (pixel >> 8) & 255, pixel & 255))
finally:
    destroy_image(image)
    close_display(display)


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
png += chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
Path(sys.argv[1]).write_bytes(png)
