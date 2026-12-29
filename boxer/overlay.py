"""The small label in the game's corner. It lives in its own thread, so it can never slow the joysticks down."""
import threading
import time


def run(app):
    try:
        import tkinter as tk
        root = tk.Tk()
        root.overrideredirect(True)
        root.attributes("-topmost", True)
        root.attributes("-alpha", 0.88)
        root.configure(bg="#B3001B")
        lbl = tk.Label(root, text="BOXSTICK", bg="#1B1F24", fg="#F3F2EF", font=("Segoe UI", 10, "bold"), padx=9, pady=3)
        lbl.pack(padx=(4, 0))
        root.geometry("+%d+%d" % (int(app.cfg.get("overlay_x", 12)), int(app.cfg.get("overlay_y", 46))))
    except Exception:
        return

    def through():                      # clicks go to the game behind it
        try:
            import ctypes
            u32 = ctypes.windll.user32
            hwnd = u32.GetParent(root.winfo_id()) or root.winfo_id()
            u32.SetWindowLongW(hwnd, -20, u32.GetWindowLongW(hwnd, -20) | 0x80000 | 0x20 | 0x80 | 0x08000000)
        except Exception:
            pass
    seen = {"text": None, "up": 0.0, "on": True}

    def again():
        try:
            text, on = app.label()
            if text != seen["text"]:
                seen["text"] = text
                lbl.config(text=text, fg="#F3F2EF" if on else "#FF6B78")
            show = bool(app.cfg.get("overlay", True))
            if show != seen["on"]:
                seen["on"] = show
                root.deiconify() if show else root.withdraw()
            if show and time.time() - seen["up"] > 2:        # stay above the game
                seen["up"] = time.time()
                root.attributes("-topmost", True)
                root.lift()
        except Exception:
            pass
        root.after(80, again)
    root.after(300, through)
    root.after(100, again)
    root.mainloop()


def start(app):
    threading.Thread(target=run, args=(app,), daemon=True).start()
