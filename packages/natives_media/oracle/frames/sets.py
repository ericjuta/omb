"""Ask the oracle for the face of many sets of faces: `python3 sets.py ORACLE frames_faces.ttc > frames_sets.txt`."""
import random, subprocess, sys

rnd = random.Random(3)
oracle, faces = sys.argv[1:]
QUERIES = ["A", "Ab", "AbM.", "\u00e9A", "\u6f22", "A\u6f22\u5b57", "\u20acA", "\u2588", "\U0010ffff", "A\u0451", "\u6f23", "\u00b7"]
sets = [[], list(range(1, 26))] + [[i] for i in range(26)]
while len(sets) < 200:
    sets.append(rnd.sample(range(26), rnd.choice([2, 3, 4, 6, 10, 25])))
for s in sets:
    subprocess.run([oracle, "choose", faces, ",".join(map(str, s)), " ".join(QUERIES)], check=True)
