"""A terminal in memory: enough of xterm to show what a program with a full screen drew, and to say in which state it
left the terminal. It answers the questions that programs ask at their start."""
import re, unicodedata


def width(c):
    if unicodedata.combining(c) or unicodedata.category(c) in ("Mn", "Me", "Cf"): return 0
    return 2 if unicodedata.east_asian_width(c) in ("W", "F") or 0x1F300 <= ord(c) <= 0x1FAFF else 1


SEQ = re.compile(r"\x1b\[([<=>?]?)([\d;:]*)([ !\"$']?)([@-~])|\x1b\]([^\x07\x1b]*)(?:\x07|\x1b\\)|\x1b[P_^X](.*?)\x1b\\|\x1b([()*+#%])(.)|\x1b([0-9=>A-Z\\a-z|}~])", re.S)


class Term:
    def __init__(self, rows, cols, reply):
        self.rows, self.cols, self.reply = rows, cols, reply
        self.main = self.blank(); self.alt = self.blank()
        self.grid = self.main
        self.history = []
        self.row = self.col = 0
        self.pending = False
        self.top, self.bottom = 0, rows - 1
        self.saved = (0, 0)
        self.modes = {25: True, 7: True}
        self.keypad = False; self.kitty = 0; self.title = ""; self.unknown = set(); self.asked = []
        self.rest = ""; self.style = ""

    def blank(self): return [[(" ", "")] * self.cols for _ in range(self.rows)]

    def resize(self, rows, cols):
        for name in ("main", "alt"):
            grid = [(line + [(" ", "")] * cols)[:cols] for line in getattr(self, name)]
            while len(grid) > rows:
                if all(c[0] == " " for c in grid[-1]) and self.row < len(grid) - 1: grid.pop()
                else:
                    gone = grid.pop(0); self.row = max(0, self.row - 1)
                    if name == "main": self.history.append(gone)
            while len(grid) < rows: grid.append([(" ", "")] * cols)
            was = self.grid is getattr(self, name)
            setattr(self, name, grid)
            if was: self.grid = grid
        self.rows, self.cols, self.top, self.bottom = rows, cols, 0, rows - 1
        self.row = min(self.row, rows - 1); self.col = min(self.col, cols - 1)

    def feed(self, text):
        text = self.rest + text; self.rest = ""
        i = 0
        while i < len(text):
            c = text[i]
            if c == "\x1b":
                m = SEQ.match(text, i)
                if not m:
                    if len(text) - i < 100000: self.rest = text[i:]; return
                    i += 1; continue
                self.sequence(m); i = m.end(); continue
            i += 1
            if c == "\r": self.col = 0; self.pending = False
            elif c in "\n\x0b\x0c": self.down()
            elif c == "\b": self.col = max(0, self.col - 1); self.pending = False
            elif c == "\t": self.col = min(self.cols - 1, (self.col // 8 + 1) * 8)
            elif c < " " or c == "\x7f": pass
            else: self.put(c)

    def put(self, c):
        w = width(c)
        if w == 0:
            at = self.col if self.pending else self.col - 1
            if at >= 0:
                while at > 0 and self.grid[self.row][at][0] == "": at -= 1
                old = self.grid[self.row][at]; self.grid[self.row][at] = (old[0] + c, old[1])
            return
        if self.pending or self.col + w > self.cols:
            if self.modes.get(7): self.col = 0; self.down()
            self.pending = False
        self.grid[self.row][self.col] = (c, self.style)
        if w == 2 and self.col + 1 < self.cols: self.grid[self.row][self.col + 1] = ("", self.style)
        if self.col + w >= self.cols: self.col = self.cols - 1; self.pending = True
        else: self.col += w

    def down(self):
        self.pending = False
        if self.row == self.bottom: self.scroll(1)
        elif self.row < self.rows - 1: self.row += 1

    def scroll(self, n):
        for _ in range(abs(n)):
            if n > 0:
                gone = self.grid.pop(self.top)
                if self.top == 0 and self.grid is self.main: self.history.append(gone)
                self.grid.insert(self.bottom, [(" ", "")] * self.cols)
            else:
                self.grid.pop(self.bottom); self.grid.insert(self.top, [(" ", "")] * self.cols)

    def sequence(self, m):
        mark, params, mid, final, osc, _dcs, _set, _x, single = m.groups()
        if osc is not None:
            kind, _, value = osc.partition(";")
            if kind in ("0", "2"): self.title = value
            if value.endswith("?"):
                self.asked.append("OSC " + osc)
                if kind == "11": self.reply("\x1b]11;rgb:1111/1111/1111\x1b\\")
                if kind == "10": self.reply("\x1b]10;rgb:eeee/eeee/eeee\x1b\\")
            return
        if final is None:
            if single is None: return
            if single == "7": self.saved = (self.row, self.col)
            elif single == "8": self.row, self.col = self.saved
            elif single == "M":
                if self.row == self.top: self.scroll(-1)
                else: self.row = max(0, self.row - 1)
            elif single == "D": self.down()
            elif single == "E": self.col = 0; self.down()
            elif single in "=>": self.keypad = single == "="
            elif single == "c": self.__init__(self.rows, self.cols, self.reply)
            return
        nums = [int(re.split(":", p)[0] or 0) if p else 0 for p in params.split(";")]
        n = nums[0] or 1
        if mark == "?" and final in "hl" and not mid:
            for mode in nums: self.mode(mode, final == "h")
            return
        if mark == "?" and final == "p" or mid == "$":
            self.asked.append(f"mode {params}")
            if nums[0] != 2027 and nums[0] in self.modes or nums[0] in (2026, 2004, 1004, 1006): self.reply(f"\x1b[?{nums[0]};{1 if self.modes.get(nums[0]) else 2}$y")
            else: self.reply(f"\x1b[?{nums[0]};0$y")
            return
        if final == "u" and mark:
            if mark == "?": self.asked.append("kitty")
            elif mark == ">": self.kitty += 1
            elif mark == "<": self.kitty = max(0, self.kitty - n)
            return
        if mark or mid:
            if mark == "" and mid == " " and final == "q": self.modes["cursor"] = nums[0]
            if mark == ">" and final == "m": self.modes["other keys"] = nums[-1] if len(nums) > 1 else 0
            if mark == ">" and final == "q": self.asked.append("version")
            return
        g = self.grid
        if final == "m": self.style = params
        elif final == "H" or final == "f":
            self.row = min(self.rows, nums[0] or 1) - 1; self.col = min(self.cols, (nums[1] if len(nums) > 1 else 1) or 1) - 1
        elif final == "A": self.row = max(0, self.row - n)
        elif final == "B" or final == "e": self.row = min(self.rows - 1, self.row + n)
        elif final == "C" or final == "a": self.col = min(self.cols - 1, self.col + n)
        elif final == "D": self.col = max(0, self.col - n)
        elif final == "E": self.row = min(self.rows - 1, self.row + n); self.col = 0
        elif final == "F": self.row = max(0, self.row - n); self.col = 0
        elif final == "G" or final == "`": self.col = min(self.cols, n) - 1
        elif final == "d": self.row = min(self.rows, n) - 1
        elif final == "K":
            a, b = {0: (self.col, self.cols), 1: (0, self.col + 1), 2: (0, self.cols)}[nums[0]]
            for x in range(a, b): g[self.row][x] = (" ", self.style)
        elif final == "J":
            if nums[0] == 3: self.history.clear()
            else:
                for y in range(self.rows):
                    for x in range(self.cols):
                        here = (y, x) >= (self.row, self.col)
                        if nums[0] == 2 or (nums[0] == 0 and here) or (nums[0] == 1 and (y, x) <= (self.row, self.col)): g[y][x] = (" ", "")
        elif final == "X":
            for x in range(self.col, min(self.cols, self.col + n)): g[self.row][x] = (" ", self.style)
        elif final == "P": g[self.row] = (g[self.row][:self.col] + g[self.row][self.col + n:] + [(" ", "")] * n)[:self.cols]
        elif final == "@": g[self.row] = (g[self.row][:self.col] + [(" ", "")] * n + g[self.row][self.col:])[:self.cols]
        elif final in "LM" and self.top <= self.row <= self.bottom:
            for _ in range(min(n, self.bottom - self.row + 1)):
                if final == "L": g.pop(self.bottom); g.insert(self.row, [(" ", "")] * self.cols)
                else: g.pop(self.row); g.insert(self.bottom, [(" ", "")] * self.cols)
        elif final == "S": self.scroll(n)
        elif final == "T": self.scroll(-n)
        elif final == "r":
            self.top = (nums[0] or 1) - 1; self.bottom = ((nums[1] if len(nums) > 1 else 0) or self.rows) - 1
            self.row = self.col = 0
        elif final == "b":
            last = g[self.row][self.col - 1][0] if self.col else " "
            for _ in range(n): self.put(last)
        elif final == "s": self.saved = (self.row, self.col)
        elif final == "u": self.row, self.col = self.saved
        elif final == "c": self.asked.append("device"); self.reply("\x1b[?62;22c")
        elif final == "n" and nums[0] == 6: self.asked.append("cursor"); self.reply(f"\x1b[{self.row + 1};{self.col + 1}R")
        elif final == "n": self.reply("\x1b[0n")
        elif final in "hl": self.modes["ansi %d" % nums[0]] = final == "h"
        elif final == "t": self.asked.append("window " + params)
        else: self.unknown.add(m.group(0))
        if final not in "mKJXSTrc@PLMnt": self.pending = False

    def mode(self, mode, on):
        if mode in (1049, 1047, 47):
            if on and self.grid is self.main:
                self.saved_main = (self.row, self.col)
                self.alt = self.blank(); self.grid = self.alt
            elif not on and self.grid is self.alt:
                self.grid = self.main
                self.row, self.col = self.saved_main
        self.modes[mode] = on

    def lines(self): return ["".join(c[0] for c in line).rstrip() for line in self.grid]
    def text(self): return "\n".join(self.lines()).rstrip("\n")
    def past(self): return ["".join(c[0] for c in line).rstrip() for line in self.history]

    def left_over(self):
        """What a program should have taken back before it ended."""
        out = [str(m) for m, on in self.modes.items() if on and m not in (25, 7, 12) and not (m == "cursor")]
        if not self.modes.get(25): out.append("hidden cursor")
        if self.kitty: out.append("kitty keys")
        if self.keypad: out.append("keypad")
        if (self.top, self.bottom) != (0, self.rows - 1): out.append("scroll region")
        if self.style not in ("", "0"): out.append("style " + self.style)
        return out
