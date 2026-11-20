import pathlib, sys
p = pathlib.Path(sys.argv[1]); block = pathlib.Path(sys.argv[2]).read_text(encoding="utf-8")
start, end = sys.argv[3], sys.argv[4]
s = p.read_text(encoding="utf-8")
i = s.index(start); j = s.index(end, i)
p.write_text(s[:i] + block + "\n" + s[j:], encoding="utf-8")
print("spliced", i, j)
