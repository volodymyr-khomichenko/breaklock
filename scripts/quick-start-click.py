import ctypes as c
import sys
x11 = c.CDLL("libX11.so.6")
xtst = c.CDLL("libXtst.so.6")
x11.XOpenDisplay.restype = c.c_void_p
display = c.c_void_p(x11.XOpenDisplay(None))
x, y = map(int, sys.argv[1:3])
xtst.XTestFakeMotionEvent(display, -1, x, y, 0)
if len(sys.argv) < 4:
    xtst.XTestFakeButtonEvent(display, 1, 1, 0)
    xtst.XTestFakeButtonEvent(display, 1, 0, 0)
x11.XSync(display, 0)
x11.XCloseDisplay(display)
