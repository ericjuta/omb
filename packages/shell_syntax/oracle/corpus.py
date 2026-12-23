#!/usr/bin/env python3
"""Writes `fixtures/corpus.txt`: generated scripts and what bash 5.3 makes of them.

    BASH53=/path/to/bash oracle/corpus.py fixtures/corpus.txt

Records end with \x1e, fields with \x1f: whether bash accepts the script (`bash -n`), whether bash
prints it so that it reads differently (a redirection may move past a reserved word, and a `;` after a
here-document in a substitution is lost), the script, and what `declare -f` prints for a function with it, or nothing when that was not asked.
"""
import random,re
W=['a','echo','x=1','$x','"$x"',"'q'",'$(b)','`b`','${x:-y}','"${x#\'a\'}"','a=(1 2)','{','}','(',')','((','))','[[',']]','if','then','else','elif','fi','for','i','in','do','done','while','until','case','esac','select','function','f()','time','!','coproc','&&','||','|','|&','&',';',';;',';&',';;&','<','>','>>','<<<','2>&1','>&-','<&3','&>','{v}>','>|','<>','-f','==','=~','<(','>(','$((','$[1+2]','\n','\\\n','#c','<<E','E','\nE\n','"','\'','`','$(','${','${x','\\','$\'a\\\'\'','$"l"','x[1]=2','x+=(','-p','--','1','==','-z','a*','@(a|b)','[a-z]','~','%','=','^','${#x}','${!x*}','${x/a/b}','$1','${10}','$*',',','[',']','x[','-eq','-a','}','{a,b}','$((1+2))','((i++))','${ b; }','${| b; }','\t','  ','declare','local','export','let','eval','[']
T=['if @;then @;fi','if @;then @;else @;fi','if @\nthen\n@\nelif @; then @; fi','while @;do @;done','until @;do @;done','for i in % %;do @;done','for i;do @;done','for ((%;%;%));do @;done','case % in %)@;;esac','case % in (%|%)@;& *) @;; esac','{ @;}','(@)','f() { @;}','function g { @;} >%','[[ % == % ]]','[[ -f % && ! ( % =~ % || -z % ) ]]','((%+1))','@|@','@&&@','@||@','@ &','! @','time @','coproc @','coproc N { @;}','select i in %;do @;done','@;@','@\n@','% %','% % >%','x=% %','x=(% %) y+=%','cat <<E\n%\nE\n','cat <<"E"|@\n%\nE\n','cat <<-E\n\t%\n\tE\n','echo "%"','echo $(@)','echo `@`','echo "$(@)"','echo ${x:-%}','echo "${x:-%}"','echo $((%))','echo <(@) >(@)','echo ${ @;}','declare x=(%) y=%','%# %','echo ${x[%]}','x[%]=%','echo $[%]','echo ${x/%/%}','echo ${x:%:%}','<% %','{v}>% %','%>&% <&-']
P=['a','b','j=$(($(a)+1))','c$[$(b)]','d${x:-$(a)}','e$(((a) b)','$x','"a b"',"'c'",'$(a)','a\\ b','${x}','1','"$x"','*','a*b','x','$((1))','`a`','foo','-n','if','done','esac','in','}','{','!','#','=','~','$\'a\'','""','"\n"','a\\\nb','[a]','(a)','a|b','$','\\','%','>','<','&',';']

def tree(r,d):
    if d<=0 or r.random()<.25: return r.choice(['a','echo b','x=1','$x',':','a "$b"','ls -l','[ a ]','true','x','f'])
    s=r.choice(T);o=''
    for c in s:
        if c=='@': o+=tree(r,d-1)
        elif c=='%': o+=r.choice(P[:20] if r.random()<.85 else P)
        else: o+=c
    return o

def toks(r):
    return ''.join(r.choice(W)+r.choice(['',' ',' ',' ']) for _ in range(r.randint(1,9)))

def mut(r,s):
    for _ in range(r.randint(1,2)):
        if not s: return s
        k=r.random();i=r.randrange(len(s))
        if k<.35: s=s[:i]+s[i+1:]
        elif k<.6: s=s[:i]+r.choice(W)+s[i:]
        elif k<.75: s=s[:i]
        elif k<.9: s=s[:i]+r.choice('()$`"\'\\{};&|<># \n')+s[i:]
        else: j=r.randrange(len(s)); s=s[:i]+s[j:]
    return s

def gen(seed,n):
    r=random.Random(seed);o=[]
    while len(o)<n:
        k=r.random()
        s=tree(r,r.randint(1,4)) if k<.4 else toks(r) if k<.7 else mut(r,tree(r,r.randint(1,3)))
        o.append(s.encode())
    return o

D=['cat <<E','cat <<E | %s','cat <<E && %s','cat <<E || %s','cat <<E; %s','if cat <<E; then %s; fi','while cat <<E | %s; do a; done','{ cat <<E; }; %s','(cat <<E | %s)','cat <<E & %s','%s | cat <<E','%s; cat <<E','cat <<E | %s | cat <<F','x $(cat <<E | %s\n1\nE\n)','f() { cat <<E; }; %s','for i in a; do cat <<E; done; %s','case a in b) cat <<E;; esac; %s','cat <<E >x | %s','if a; then cat <<E; else %s; fi','a && cat <<E','time cat <<E | %s','! cat <<E','coproc cat <<E','select i; do cat <<E | %s; done']

def docs(seed,n):
    r=random.Random(seed);o=[]
    def cmdl(d): 
        return r.choice(['a','a; b','a & b','a || b','[[ a ]]','{ a; }','(a)','if a; then b; fi','while a; do b; done','for i; do a; b; done','case a in b) c; d;; esac','f() { a; }; g','until a; b; do c; d; done','x=1','((a)); b','$(a; b)','a | b; c','a\nb','[[ a ]] && b; c'])
    while len(o)<n:
        s=''; 
        for _ in range(r.randint(1,3)):
            t=r.choice(D); c=t%cmdl(0) if '%s' in t else t
            if s and r.random()<.5: s+=r.choice(['; ',' && ',' | ',' & '])+c
            else: s+=('\n' if s else '')+c
            if '$(cat' not in c or r.random()<.2:
              if r.random()<.75:
                k=re.findall(r'<<([EF])',c) if '$(' not in c else []
                s+='\n'+''.join('1\n'+x+'\n' for x in k)
        if r.random()<.5: s+='; '+cmdl(0)
        o.append(s.encode())
    return o


def joins(r, s):
    s = bytearray(s)
    for _ in range(r.randint(1, 3)):
        i = r.randint(0, len(s))
        s[i:i] = b'\\\n'
    return bytes(s)


def main():
    import os, subprocess, sys, tempfile
    bash = os.environ['BASH53']
    env = {'LC_ALL': 'C.UTF-8', 'PATH': '/nonexistent'}
    r = random.Random(7)
    scripts = gen(101, 4300) + docs(102, 1000) + [joins(r, s) for s in gen(103, 1200)]
    seen, out = set(), []
    word = rb'(!|coproc|esac|then|else|elif|fi|do|done|if|for|while|until|case|select|function|time|in|\{|\}|\[\[|\]\])([\s;)|&]|$)'
    with tempfile.TemporaryDirectory() as cwd:
        def run(text, *args):
            return subprocess.run([bash, '--norc', *args, '/dev/stdin'], input=text, capture_output=True, env=env, cwd=cwd)
        for s in scripts:
            if s in seen or b'\x1e' in s or b'\x1f' in s:
                continue
            seen.add(s)
            ok = run(s, '-n').returncode == 0
            moved = re.search(rb'[<>]&?[^;|&\n]*?(\\\n[^;|&\n]*?)*[\s)`\'"]+' + word, s) is not None
            moved = moved or b'$(cat <<' in s
            shown = b''
            # A `}` could end the function early: then more than its definition would run.
            if ok and len(out) % 2 == 0 and b'}' not in s:
                shown = run(b'f(){ ' + s + b'\n}\ndeclare -f f\n').stdout.strip(b'\n')
            out.append(b'\x1f'.join([b'01'[ok:ok + 1], b'01'[moved:moved + 1], s, shown]))
    open(sys.argv[1], 'wb').write(b'\x1e'.join(out))


main()
