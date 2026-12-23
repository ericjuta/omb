import re,glob,os
for f in glob.glob('test/**/*.ts',recursive=True):
    s=open(f).read(); up='../'*f.count('/')
    s=s.replace('"bun:test"',f'"{up}rec/test"').replace('"@oh-my-pi/omptype/ark"',f'"{up}rec/ark"')
    for m in ['ark','type','typebox','zod']: s=s.replace(f'"../src/{m}"',f'"../rec/{m}"')
    s=s.replace('"../src"','"../rec/index"').replace('"../src/','"../real/')
    open(f,'w').write(s)
