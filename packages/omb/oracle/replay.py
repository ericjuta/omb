"""Runs omb and omp against the same scripted model on 127.0.0.1 and compares everything that can be seen:
exit status, stdout, stderr, whole requests with their headers, and the session files.

    python3 replay.py record  <work directory> <directory of the installed omp> [scenario ..]
    python3 replay.py compare <work directory> <omb program> [scenario ..]

With OMB_SHELL_ENGINE=embedded in the environment, omb runs commands in its own shell.

The work directory must be an empty scratch directory or one of an earlier `record`. Every run gets a home of its own
in it and an empty environment, so nothing of the user's omp is read or written.

The scripts start themselves again with `scripts/offline`, so nothing but 127.0.0.1 can be reached.
"""
import difflib, io, json, os, pwd, re, shutil, subprocess, sys, time, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = ""
OMP = ""


OFFLINE = os.path.normpath(HERE + "/../../../scripts/offline")


def enclose():
    """Starts this script again where only 127.0.0.1 can be reached."""
    if "OMB_OFFLINE" not in os.environ:
        engine = ["OMB_SHELL_ENGINE=" + os.environ["OMB_SHELL_ENGINE"]] if "OMB_SHELL_ENGINE" in os.environ else []
        os.execv(OFFLINE, [OFFLINE, *engine, sys.executable, *sys.argv])
    check_enclosed()


def check_enclosed():
    if subprocess.run([OFFLINE, "--check"]).returncode != 0:
        raise SystemExit("refused: this process can reach other machines")


def fresh(d, files):
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(d + "/h/.omp/agent")
    os.makedirs(d + "/w")
    os.makedirs(d + "/tmp")
    for name, text in (files or {}).items():
        path = d + "/" + name
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(text if isinstance(text, bytes) else text.encode())
    # Lists that are sorted by time must not depend on how fast the files were written.
    then = int(time.time()) - 7200
    for root, dirs, names in os.walk(d):
        for name in dirs + names:
            os.utime(root + "/" + name, (then, then))


def run(d, program, script, args, files, prepare=None, limit=120, piped=None):
    """`prepare` gets the directory once the files are in it. After `limit` seconds the program is ended. `piped`: what it reads on stdin."""
    if not os.path.realpath(d).startswith(os.path.realpath(WORK) + "/") or os.path.realpath(d).startswith(os.path.realpath(pwd.getpwuid(os.getuid()).pw_dir) + "/.omp"):
        raise SystemExit("refused: " + d)
    check_enclosed()
    fresh(d, files)
    if prepare:
        prepare(d)
    with open(d + "/script.json", "w") as f:
        json.dump(script, f)
    log = d + "/log.jsonl"
    open(log, "w").close()
    server = subprocess.Popen(["bun", "--no-install", HERE + "/server.ts", d + "/script.json", log], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    port = server.stdout.readline().strip()
    home = d + "/h"
    models = home + "/.omp/agent/models.yml"
    if os.path.exists(models):
        with open(models) as f:
            text = f.read().replace("@PORT@", port)
        with open(models, "w") as f:
            f.write(text)
    env = {
        "PATH": os.environ["PATH"], "HOME": home, "XDG_CONFIG_HOME": home + "/c", "XDG_DATA_HOME": home + "/d", "XDG_STATE_HOME": home + "/s", "XDG_CACHE_HOME": home + "/x",
        "TMPDIR": d + "/tmp", "ANTHROPIC_BASE_URL": "http://127.0.0.1:" + port, "ANTHROPIC_API_KEY": "test-key", "MY_KEY": "test-key", "HTTPS_PROXY": "http://127.0.0.1:9", "HTTP_PROXY": "http://127.0.0.1:9", "NO_PROXY": "127.0.0.1", "AWS_EC2_METADATA_DISABLED": "true", "PI_AI_CODEX_CLIENT_VERSION": "0.99.0", "TERM": "dumb",
    }
    if program != "omp" and "OMB_SHELL_ENGINE" in os.environ:
        env["OMB_SHELL_ENGINE"] = os.environ["OMB_SHELL_ENGINE"]
    command = ["bun", "--no-install", OMP + "/node_modules/@oh-my-pi/pi-coding-agent/src/cli.ts"] if program == "omp" else [program]
    try:
        p = subprocess.run(command + args, cwd=d + "/w", env=env, **({"stdin": subprocess.DEVNULL} if piped is None else {"input": piped}), capture_output=True, text=True, timeout=limit)
    finally:
        server.terminate()
        server.wait()
    sessions = []
    for root, _, names in os.walk(home):
        for name in sorted(names):
            if name.endswith(".jsonl") and "sessions" in root:
                with open(os.path.join(root, name)) as f:
                    sessions.append(f.read())
    with open(log) as f:
        requests = [json.loads(line) for line in f]
    left = left_of(home)
    return {"left": left, "code": p.returncode, "out": p.stdout, "err": p.stderr, "requests": requests, "sessions": sessions, "dir": d}


def left_of(home):
    """The programs of this run that go on after it. They are ended."""
    found = []
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/environ", "rb") as f:
                own = ("HOME=" + home).encode() in f.read().split(b"\0")
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                command = f.read().replace(b"\0", b" ").decode(errors="replace").strip()
        except OSError:
            continue
        if own and command:
            found.append(command)
            os.kill(int(pid), 9)
    return sorted(found)


def msg(blocks, stop="end_turn", n=[0], usage_in=100, out=20):
    n[0]+=1
    ev=[{"type":"message_start","message":{"id":f"msg_{n[0]:04d}","type":"message","role":"assistant","model":"claude-sonnet-4-5-20250929","content":[],"stop_reason":None,"stop_sequence":None,"usage":{"input_tokens":usage_in,"output_tokens":1,"cache_creation_input_tokens":0,"cache_read_input_tokens":0}}}]
    for i,b in enumerate(blocks):
        k=b[0]
        if k=="text":
            ev.append({"type":"content_block_start","index":i,"content_block":{"type":"text","text":""}})
            for p in b[1]: ev.append({"type":"content_block_delta","index":i,"delta":{"type":"text_delta","text":p}})
        elif k=="think":
            ev.append({"type":"content_block_start","index":i,"content_block":{"type":"thinking","thinking":"","signature":""}})
            for p in b[1]: ev.append({"type":"content_block_delta","index":i,"delta":{"type":"thinking_delta","thinking":p}})
            ev.append({"type":"content_block_delta","index":i,"delta":{"type":"signature_delta","signature":"c2ln"}})
        elif k=="tool":
            ev.append({"type":"content_block_start","index":i,"content_block":{"type":"tool_use","id":b[1],"name":b[2],"input":{}}})
            s=json.dumps(b[3]); h=len(s)//2
            for p in (s[:h],s[h:]): ev.append({"type":"content_block_delta","index":i,"delta":{"type":"input_json_delta","partial_json":p}})
        ev.append({"type":"content_block_stop","index":i})
    ev.append({"type":"message_delta","delta":{"stop_reason":stop,"stop_sequence":None},"usage":{"output_tokens":out}})
    ev.append({"type":"message_stop"})
    return {"events":ev}


T=["--tools","read,write,edit,bash"]; M=["--model","anthropic/claude-sonnet-4-5"]
E429={"status":429,"headers":{"retry-after":"1"},"body":json.dumps({"type":"error","error":{"type":"rate_limit_error","message":"slow down"}})}
E400={"status":400,"body":json.dumps({"type":"error","error":{"type":"invalid_request_error","message":"bad thing"}})}
E500={"status":500,"body":json.dumps({"type":"error","error":{"type":"api_error","message":"boom"}})}
E401={"status":401,"body":json.dumps({"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}})}
done=msg([("text",["Done","."])])
def tool(*c): return msg([("text",["Working."])]+[("tool",f"toolu_{i+1:02d}",n,a) for i,(n,a) in enumerate(c)],"tool_use")
cut=msg([("text",["Half an ","answer"])]); cut["events"]=cut["events"][:4]; cut["cut"]=True
S={
"text":dict(script=[msg([("text",["Hello"," there."])])],args=T+["Say hello"]),
"thinking":dict(script=[msg([("think",["Let me"," think"]),("text",["42"])])],args=T+["Think"]),
"read":dict(script=[tool(("read",{"path":"a.txt"})),done],args=T+["Read it"],files={"w/a.txt":"one\ntwo\nthree\n"}),
"write":dict(script=[tool(("write",{"path":"b.txt","content":"new\n"})),done],args=T+["Write it"]),
"edit":dict(script=[tool(("edit",{"input":"@@:open a.txt\n@@:find\ntwo\n@@:rep\nTWO\n"})),done],args=T+["Edit it"],files={"w/a.txt":"one\ntwo\nthree\n"}),
"bash":dict(script=[tool(("bash",{"command":"echo hi; echo err >&2; exit 3"})),done],args=T+["Run it"]),
"many":dict(script=[tool(("read",{"path":"a.txt"}),("bash",{"command":"echo x"}),("write",{"path":"c.txt","content":"c\n"})),done],args=T+["Do all"],files={"w/a.txt":"one\n"}),
"refused":dict(script=[tool(("bash",{"command":"touch no.txt"})),done],args=T+["--approval-mode","always-ask","Run it"]),
"unknown_tool":dict(script=[tool(("nope",{"x":1})),done],args=T+["Run it"]),
"bad_args":dict(script=[tool(("read",{"file":1})),done],args=T+["Run it"]),
"error400":dict(script=[E400],args=T+["Hi"]),
"error401":dict(script=[E401],args=T+["Hi"]),
"error500":dict(script=[E500,done],args=T+["Hi"]),
"rate":dict(script=[E429,done],args=T+["Hi"]),
"cut":dict(script=[cut,done],args=T+["Hi"]),
"empty":dict(script=[msg([]),done],args=T+["Hi"]),
"two":dict(script=[done,msg([("text",["Second."])])],args=T+["Hi","Again"]),
}


def responses(items, n=[0]):
    """The events of an OpenAI Responses stream. An item is a text or (call id, name, arguments)."""
    n[0]+=1
    done=[]; ev=[]
    base={"id":f"resp_{n[0]:04d}","object":"response","created_at":1,"model":"gpt-5","status":"in_progress","output":[]}
    ev.append({"type":"response.created","response":base})
    for i,x in enumerate(items):
        if isinstance(x,str):
            part={"type":"output_text","text":x,"annotations":[]}
            item={"id":f"msg_{n[0]}_{i}","type":"message","role":"assistant","status":"completed","content":[part]}
            ev.append({"type":"response.output_item.added","output_index":i,"item":{**item,"status":"in_progress","content":[]}})
            at={"item_id":item["id"],"output_index":i,"content_index":0}
            ev.append({"type":"response.content_part.added",**at,"part":{**part,"text":""}})
            for p in (x[:len(x)//2],x[len(x)//2:]): ev.append({"type":"response.output_text.delta",**at,"delta":p})
            ev.append({"type":"response.output_text.done",**at,"text":x})
            ev.append({"type":"response.content_part.done",**at,"part":part})
        else:
            args=json.dumps(x[2])
            item={"id":f"fc_{n[0]}_{i}","type":"function_call","call_id":x[0],"name":x[1],"arguments":args,"status":"completed"}
            ev.append({"type":"response.output_item.added","output_index":i,"item":{**item,"status":"in_progress","arguments":""}})
            ev.append({"type":"response.function_call_arguments.delta","item_id":item["id"],"output_index":i,"delta":args})
            ev.append({"type":"response.function_call_arguments.done","item_id":item["id"],"output_index":i,"arguments":args})
        ev.append({"type":"response.output_item.done","output_index":i,"item":item})
        done.append(item)
    use={"input_tokens":100,"input_tokens_details":{"cached_tokens":0},"output_tokens":20,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":120}
    ev.append({"type":"response.completed","response":{**base,"status":"completed","output":done,"usage":use}})
    return {"events":[{**e,"sequence_number":i} for i,e in enumerate(ev)]}
OWN={"h/.omp/agent/models.yml":"""providers:
  mine:
    baseUrl: http://127.0.0.1:@PORT@/v1
    api: openai-responses
    apiKey: MY_KEY
    models:
      - id: gpt-5
        name: gpt-5
        reasoning: true
        contextWindow: 200000
        maxTokens: 32000
"""}
S["grep"]=dict(script=[tool(("grep",{"pattern":"t[wh]"})),done],args=["--tools","read,grep,glob","Look"],files={"w/a.txt":"one\ntwo\nthree\n","w/d/b.txt":"two\n"})
# A change that is only prepared. Without `bash` omp too offers `resolve` and `reject` as tools. The second model goes on
# with something else, until it is made to call `reject`.
RENAME=("ast_edit",{"ops":[{"pat":"log($A)","out":"note($A)"}],"paths":["a.ts"]}); STAGE=["--tools","read,ast_edit"]
S["staged"]=dict(script=[tool(RENAME),tool(("resolve",{"reason":"It is right."})),tool(RENAME),done],args=STAGE+["Rename it"],files={"w/a.ts":"log(1);\nlog(2);\n"})
S["staged_off"]=dict(script=[tool(RENAME),tool(("read",{"path":"a.ts"})),tool(("reject",{"reason":"No."})),tool(("reject",{"reason":"Again."})),tool(("resolve",{"reason":"Yes."})),done],args=STAGE+["Rename it"],files={"w/a.ts":"log(1);\n"})
S["glob"]=dict(script=[tool(("glob",{"path":"**/*.txt"})),done],args=["--tools","read,grep,glob","Look"],files={"w/a.txt":"one\n","w/d/b.txt":"two\n"})
S["ast_grep"]=dict(script=[tool(("ast_grep",{"pat":"log($A)","path":"src/**/*.ts"})),done],args=["--tools","read,grep","Look"],files={"w/src/a.ts":"log(1)\nlet x = log(2)\n","h/.omp/agent/config.yml":"astGrep:\n  enabled: true\n"})
def pdf(text):
    """A page with one line of text."""
    page=f"BT /F1 24 Tf 72 700 Td ({text}) Tj ET"
    parts=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(page)} >>\nstream\n{page}\nendstream","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out="%PDF-1.4\n"; at=[]
    for i,x in enumerate(parts):
        at.append(len(out)); out+=f"{i+1} 0 obj\n{x}\nendobj\n"
    table=len(out); out+=f"xref\n0 {len(parts)+1}\n0000000000 65535 f \n"+"".join(f"{n:010d} 00000 n \n" for n in at)
    return out+f"trailer\n<< /Size {len(parts)+1} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n"
S["pdf"]=dict(script=[tool(("read",{"path":"a.pdf"})),done],args=T+["Read it"],files={"w/a.pdf":pdf("Hello from a page")})
S["svg"]=dict(script=[tool(("read",{"path":"a.svg"})),done],args=T+["Read it"],files={"w/a.svg":'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>'})
SOFT={"h/.omp/agent/config.yml":"compaction:\n  methodOrder: [soft]\n  asyncEnabled: false\n  thresholdTokens: 100000\n  keepRecentTokens: 10\n"}
def docx(text):
    """A document of Word with one paragraph."""
    kinds="http://schemas.openxmlformats.org/"
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w") as z:
        for name,xml in (("[Content_Types].xml",f'<Types xmlns="{kinds}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
            ("_rels/.rels",f'<Relationships xmlns="{kinds}package/2006/relationships"><Relationship Id="r1" Type="{kinds}officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
            ("word/document.xml",f'<w:document xmlns:w="{kinds}wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>')):
            z.writestr(zipfile.ZipInfo(name,(2026,1,1,0,0,0)),'<?xml version="1.0"?>'+xml)
    return out.getvalue()
def billed(m,tokens):
    """The same answer to a prompt of that many tokens."""
    m=json.loads(json.dumps(m)); m["events"][0]["message"]["usage"]["input_tokens"]=tokens
    return m
SUMMARY=[msg([("text",["## Goal\nThe summary."])]),msg([("text",["Short words."])])]
LONG={"status":400,"body":json.dumps({"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 213462 tokens > 200000 maximum"}})}
S["compact_mid"]=dict(script=[done,billed(tool(("read",{"path":"a.txt"})),150000),SUMMARY[0],*SUMMARY,done],args=T+["First","Read it"],files={**SOFT,"w/a.txt":"one\n"})
S["compact_after"]=dict(script=[done,billed(done,150000),*SUMMARY,done],args=T+["First","Second","Third"],files=SOFT)
S["compact_overflow"]=dict(script=[done,LONG,*SUMMARY,done],args=T+["First "+"and more "*4000,"Second"],files=SOFT)
S["compact_useless"]=dict(script=[done,LONG,*SUMMARY,done],args=T+["First","Second"],files=SOFT)
S["compact_nothing"]=dict(script=[LONG],args=T+["First"],files=SOFT)
CONTEXT={"h/.omp/agent/AGENTS.md":"Answer in short sentences.\n","w/AGENTS.md":"# Project\n\nUse tabs.\n","w/.omp/rules/style.md":"---\ndescription: How code looks\n---\nNo trailing blanks.\n",
    "w/.omp/rules/always.md":"---\nalwaysApply: true\n---\nNever push.\n","w/.omp/skills/deploy/SKILL.md":"---\nname: deploy\ndescription: Use it to deploy\n---\nRun make.\n"}
# A model of the user's own provider that speaks the Responses API, with the order that applies when nothing is set: first the
# provider's own compaction, if models.yml says that it has one, then pictures, if the model sees them.
def own_way(model,more=""): return {"h/.omp/agent/models.yml":OWN["h/.omp/agent/models.yml"]+model,"h/.omp/agent/config.yml":"compaction:\n  asyncEnabled: false\n  thresholdTokens: 100000\n  keepRecentTokens: 10\n"+more}
def filled_up(r,tokens=150000):
    """The same answer to a prompt of that many tokens."""
    r=json.loads(json.dumps(r)); u=r["events"][-1]["response"]["usage"]; u["input_tokens"]=tokens; u["total_tokens"]=tokens+20
    return r
SEALED={"type":"compaction","id":"cmp_1","encrypted_content":"sealed-1"}
def sealed(n=[0]):
    n[0]+=1; base={"id":f"resp_c{n[0]}","object":"response","created_at":1,"model":"gpt-5","status":"completed","output":[SEALED],"usage":{"input_tokens":100,"input_tokens_details":{"cached_tokens":0},"output_tokens":20,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":120}}
    return {"events":[{"type":"response.created","response":{**base,"status":"in_progress","output":[]},"sequence_number":0},{"type":"response.output_item.done","output_index":0,"item":SEALED,"sequence_number":1},{"type":"response.completed","response":base,"sequence_number":2}]}
AT_ENDPOINT={"status":200,"body":json.dumps({"id":"resp_e","object":"response.compaction","created_at":1,"output":[{"type":"message","role":"user","content":[{"type":"input_text","text":"The door code is zebra-42."}]},SEALED],"usage":{"input_tokens":100,"output_tokens":20,"total_tokens":120}})}
SEES="        input: [text, image]\n"; HAS="        remoteCompaction:\n          enabled: true\n"; STREAMS=HAS+"          v2StreamingEnabled: true\n"
FACT=["The door code is zebra-42.","Second","Third"]
def native(way,*answers): return dict(script=[responses(["Noted."]),filled_up(responses(["Yes."])),*answers,responses(["It is zebra-42."]),responses(["Bye."])],args=T+["--model","mine/gpt-5",*FACT],files=own_way(way),model=[])
S["native_streamed"]=native(STREAMS+SEES,sealed())
S["native_endpoint"]=native(HAS+SEES,AT_ENDPOINT)
S["native_refused"]=native(STREAMS+SEES,{"status":404,"body":json.dumps({"error":{"message":"no such thing"}})})
S["native_none"]=native(SEES)
S["native_blind"]=native("        input: [text]\n",responses(["## Goal\nThe door code is zebra-42.\n\n## Next steps\nnone"]),responses(["Short words."]))
# The scenes below were recorded when these did not exist yet: their answers count from 1 again.
responses.__defaults__[0][0]=0
S["context"]=dict(script=[done],args=T+["Hi"],files=CONTEXT)
S["context_off"]=dict(script=[done],args=T+["--no-context-files","--no-rules","--no-skills","Hi"],files=CONTEXT)
S["mention"]=dict(script=[done,done],args=T+["Compare @a.txt with @d and @nothing.txt","And @a.txt again"],files={"w/a.txt":"one\ntwo\n","w/d/b.txt":"three\n"})
S["local"]=dict(script=[tool(("read",{"path":"local://"})),tool(("write",{"path":"local://plans/x.md","content":"x\n"})),tool(("read",{"path":"local://"}),("read",{"path":"local://plans"})),done],args=T+["Look"])
S["json"]=dict(script=[tool(("read",{"path":"a.json?q=.b[]"})),done],args=T+["Look"],files={"w/a.json":'{"b":[1,{"c":2}]}\n'})
S["own_text"]=dict(script=[responses(["Hello there."])],args=T+["--model","mine/gpt-5","Say hello"],files=OWN,model=[])
S["own_tool"]=dict(script=[responses(["Working.",("call_1","read",{"path":"a.txt"})]),responses(["Done."])],args=T+["--model","mine/gpt-5","Read it"],files={**OWN,"w/a.txt":"one\n"},model=[])
# A secret of the user's that a tool finds: the provider gets a short name for it, and a call that uses the name gets the
# secret. Models of Anthropic get the long placeholder.
HIDDEN={"h/.omp/agent/config.yml":"secrets:\n  enabled: \"on\"\n","h/.omp/agent/secrets.yml":"- type: plain\n  content: hunter2hunter2\n","w/a.txt":"pw: hunter2hunter2\n"}
S["own_secret"]=dict(script=[responses([("call_1","read",{"path":"a.txt"})]),responses(["Working.",("call_2","bash",{"command":"printf %s '$$SEC1$$' | sha256sum > sum.txt; cat sum.txt"})]),responses(["It is $$SEC1$$, not $$SEC2$$."])],
    args=T+["--model","mine/gpt-5","Read it"],files={**OWN,**HIDDEN},model=[])
S["secret"]=dict(script=[tool(("read",{"path":"a.txt"})),msg([("text",["It is hunter2","hunter2, not $$SEC1$$."])])],args=T+["Read it"],files=HIDDEN)
S["own_high"]=dict(script=[responses(["Done."])],args=T+["--model","mine/gpt-5:high","Hi"],files=OWN,model=[])
S["no_model"]=dict(script=[done],args=T+["Hi"],model=[])


def config(text): return {"h/.omp/agent/config.yml":text}
# One answer of `done` costs $0.0006 at the list price of the model.
STALE=[tool(("read",{"path":"a.txt"})),tool(("read",{"path":"a.txt:1-1"})),tool(("read",{"path":"a.txt"})),done,done,done]
S["stale"]=dict(script=STALE,args=T+["Read it","Second","Third"],files={"w/a.txt":"one\ntwo\n"})
S["stale_kept"]=dict(script=STALE,args=T+["Read it","Second","Third"],files={**config("compaction:\n  supersedeReads: false\n"),"w/a.txt":"one\ntwo\n"})
S["stale_alone"]=dict(script=STALE,args=T+["Read it","Second","Third"],files={**config("compaction:\n  enabled: false\n"),"w/a.txt":"one\ntwo\n"})
S["cap_mid"]=dict(script=[tool(("read",{"path":"a.txt"})),done],args=T+["Read it"],files={**config("session:\n  maxCost: 0.0005\n"),"w/a.txt":"one\n"})
S["cap_two"]=dict(script=[done,done],args=T+["--max-cost","0.0005","First","Second"])
S["cap_warn"]=dict(script=[done,done],args=T+["--warn-cost","0.0005","First","Second"])
S["cap_summary"]=dict(script=[done,billed(done,150000),*SUMMARY,done],args=T+["--max-cost","0.4","First","Second","Third"],files=SOFT)
S["cap_bad"]=dict(script=[done],args=T+["Hi"],files=config("session:\n  maxCost: -1\n"))
S["cap_resume"]=dict(script=[done],args=T+["--max-cost","0.5","--resume","../h/sessions/spent.jsonl","Go on"],prepare=lambda d:spent(d))
PICTURE=bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f8cfc0000003010100c9fe92ef0000000049454e44ae426082")
LOOK=("read",{"path":"a.txt"})
S["loop"]=dict(script=[tool(LOOK),tool(LOOK),tool(LOOK),tool(LOOK),tool(LOOK),done],args=T+["Read it"],files={"w/a.txt":"one\n"})
S["loop_unknown"]=dict(script=[tool(("nope",{"x":1})),tool(("nope",{"x":2})),done],args=T+["Run it"],files=config("model:\n  toolCallLoopGuard:\n    threshold: 2\n"))
# A picture on the command line: resized with a note, as it is, and between a text file and two prompts.
S["picture_argument"]=dict(script=[done],args=["--tools","read","@a.png","What is it?"],files={"w/a.png":PICTURE})
S["picture_argument_as_it_is"]=dict(script=[done],args=["--tools","read","@a.png"],files={**config("images:\n  noAutoResize: true\n"),"w/a.png":PICTURE})
S["picture_argument_among_others"]=dict(script=[done,done],args=["--tools","read","@a.txt","@a.png","First","Second"],files={"w/a.txt":"one\n","w/a.png":PICTURE})
S["picture_argument_blocked"]=dict(script=[done],args=["--tools","read","@a.png","What is it?"],files={**config("images:\n  blockImages: true\n"),"w/a.png":PICTURE})
DOCX=docx("The bridge is closed.")
S["document_argument"]=dict(script=[done],args=["--tools","read","@a.docx","Sum it up"],files={"w/a.docx":DOCX})
S["document_argument_broken"]=dict(script=[done],args=["--tools","read","@a.docx","Sum it up"],files={"w/a.docx":b"nothing"})
S["document_argument_pdf"]=dict(script=[done],args=["--tools","read","@a.pdf","Sum it up"],files={"w/a.pdf":pdf("Closed on Monday")})
S["no_pictures"]=dict(script=[tool(("read",{"path":"a.png"})),done],args=T+["Read it"],files={**config("images:\n  blockImages: true\n"),"w/a.png":PICTURE})


# Agents. Their steps have `when`: a text of their assignment, and none of the words of the first prompt, which only the
# session at the top has. The other steps are for that one.
JUDGE="Do not execute this state"
def to(who,step,*more): return {**step,"when":[who,"!START","!"+JUDGE,*more]}
def slow(step,ms): return {**step,"delayMs":ms}
def said(text): return msg([("text",[text])])
def spawn(*tasks,**more): return tool(("task",{"context":"# Goal\nLook around.","tasks":list(tasks),**more}))
A={"name":"Alpha","task":"ALPHA: say what you see."}; B={"name":"Beta","task":"BETA: say what you see."}
# omp lets a model choose how hard an agent with the level `auto` thinks.
JUDGED=[{**said("low"),"when":[JUDGE]} for _ in range(4)]
AT=["--tools","read,write,edit,bash,task"]
S["agents_two"]=dict(script=[spawn(A,B),said("Waiting."),done,to("ALPHA",slow(said("Alpha saw one."),600)),to("BETA",slow(tool(("read",{"path":"a.txt"})),600)),to("BETA",said("Beta saw two."),"tool_result")]+JUDGED,args=AT+["START both"],files={"w/a.txt":"one\n"})
# The session and its agent change the same file: both are in the one journal of the session, `changes.jsonl`.
S["agents_edit"]=dict(script=[tool(("write",{"path":"a.txt","content":"one\n2\n"})),spawn(A),said("Waiting."),done,to("ALPHA",slow(tool(("write",{"path":"a.txt","content":"1\n2\n"})),600)),to("ALPHA",said("Alpha wrote."),"tool_result")]+JUDGED,args=AT+["START it"],files={"w/a.txt":"one\ntwo\n"})
SHAPE={"type":"object","properties":{"count":{"type":"number"}},"required":["count"]}
S["agents_schema"]=dict(script=[spawn({**A,"outputSchema":SHAPE}),said("Waiting."),done,to("ALPHA",slow(tool(("yield",{"data":{"count":"many"}})),300)),to("ALPHA",tool(("yield",{"data":{"count":3}})),"tool_result")]+JUDGED,args=AT+["START it"],files=config("task:\n  structured: true\n"))
S["agents_late"]=dict(script=[spawn(A),said("Waiting."),done,to("ALPHA",slow(said("Never."),20000))]+JUDGED,args=AT+["START it"],files=config("task:\n  maxRuntimeMs: 2000\n"))
S["agents_end"]=dict(script=[spawn(A),said("Waiting."),done,to("ALPHA",tool(("bash",{"command":"sleep 3000"})))]+JUDGED,args=AT+["--max-time","5","START it"])
S["agents_nowait"]=dict(script=[spawn(A),said("Waiting."),done,to("ALPHA",tool(("bash",{"command":"sleep 3000"})))]+JUDGED,args=AT+["START it"],files=config("async:\n  printWake: false\n"))
S["agents_ask"]=dict(script=[spawn(A),said("Waiting."),done,to("ALPHA",slow(tool(("bash",{"command":"touch no.txt"})),300)),to("ALPHA",said("I may not."),"tool_result")]+JUDGED,args=AT+["--approval-mode","always-ask","START it"],files=config("tools:\n  approval:\n    task: allow\n"))
# Four paid answers pass the cap. How many requests go out depends on who is paid first, so the order is fixed: in the first
# scenario Alpha asks again while Beta's answer is still to come, in the second both have paid before either goes on.
S["agents_cap"]=dict(script=[spawn(A,B),said("Waiting."),done,to("ALPHA",slow(tool(LOOK),500)),to("ALPHA",slow(tool(LOOK),500)),to("BETA",slow(tool(LOOK),8000))]+JUDGED,args=AT+["--max-cost","0.0020","START both"],files={"w/a.txt":"one\n"})
S["agents_cap_both"]=dict(script=[spawn(A,B),said("Waiting."),done,*[to(who,slow(tool(("bash",{"command":"sleep 2"})),500)) for who in("ALPHA","BETA")]]+JUDGED,args=AT+["--max-cost","0.0020","START both"])

# Jobs in the background. A command goes there a second before its time is over. omp also takes what `&` left running.
JT=["--tools","read,write,edit,bash,task,wait"]
LATE=("bash",{"command":"echo early; sleep 30","timeout":3})
S["jobs_wakes"]=dict(script=[tool(LATE),said("Waiting."),done],args=JT+["START it"])
S["jobs_wait"]=dict(script=[tool(LATE),tool(("wait",{})),done],args=JT+["START it"])
S["jobs_kill"]=dict(script=[tool(("bash",{"command":"sleep 3000","timeout":5})),tool(("read",{"path":"proc://"}),("read",{"path":"proc://nobody"})),tool(("write",{"path":"proc://sleep-1/kill","content":""}),("write",{"path":"proc://nobody/kill","content":""})),tool(("wait",{})),done],args=JT+["START it"])
S["jobs_end"]=dict(script=[tool(("bash",{"command":"sleep 3000 &"})),done],args=JT+["--max-time","4","START it"])
# Named services, which a daemon keeps. Both programs start their own, below the HOME of the run; `left_of` ends it.
WEB=("bash",{"command":"echo listening; sleep 3000","name":"web","ready":{"log":"listening"}})
S["services"]=dict(script=[tool(WEB),tool(("read",{"path":"proc://"}),("read",{"path":"proc://web"})),tool(("bash",{"command":"o2ctl services list"})),tool(("bash",{"command":"o2ctl services logs web --lines 5"})),tool(("bash",{"command":"o2ctl services status nobody"})),tool(WEB),tool(("write",{"path":"proc://web/kill","content":""})),tool(("read",{"path":"proc://web"})),done],args=JT+["START it"])
S["services_ends"]=dict(script=[tool(("bash",{"command":"echo listening; sleep 2; echo ERR one; sleep 1; exit 3","name":"web","ready":{"log":"listening"},"notify":"ERR"})),tool(("wait",{})),tool(("wait",{})),done],args=JT+["START it"])
S["services_late"]=dict(script=[tool(("bash",{"command":"sleep 3000","name":"web","ready":{"log":"listening","timeout":1}})),tool(("bash",{"command":"true","name":"no good"})),done],args=JT+["START it"])
S["services_unasked"]=dict(script=[tool(("bash",{"command":"o2ctl services list"})),tool(("read",{"path":"proc://web"})),done],args=JT+["START it"])
S["agents_read"]=dict(script=[spawn(A),tool(("wait",{})),tool(("read",{"path":"agent://Alpha"}),("read",{"path":"history://Alpha"}),("read",{"path":"history://"}),("read",{"path":"agent://Nobody"})),done,to("ALPHA",slow(said("Alpha saw one."),600))]+JUDGED,args=JT+["START it"])
S["agents_talk"]=dict(script=[spawn(A),tool(("wait",{})),tool(("write",{"path":"agent://Alpha","content":"ALPHA, once more?"})),tool(("wait",{})),done,to("ALPHA",slow(said("Alpha saw one."),600)),to("ALPHA",slow(said("Alpha saw two."),300))]+JUDGED,args=JT+["START it"])
MCP={"h/.omp/agent/mcp.json":json.dumps({"mcpServers":{"demo":{"command":"python3","args":[os.path.normpath(HERE+"/../../ca_mcp/fixtures/server.py"),"legacy"]}}}),**config("mcp:\n  shared: false\n")}
S["mcp"]=dict(script=[tool(("mcp__demo_echo",{"text":"hi"})),tool(("bash",{"command":"mcp__demo_echo --help"})),done],args=T+["Use the server"],files=MCP)
S["mcp_all"]=dict(script=[tool(("mcp__demo_echo",{"text":"hi"})),done],args=["Use the server"],files=MCP)
S["mcp_none"]=dict(script=[done],args=["--no-tools","Use the server"],files=MCP)
# Extensions of the user. Both programs run them in Bun; what the model gets must be the same.
def extension(body): return {"h/.omp/agent/extensions/e.ts":"export default pi => {\n"+body+"\n};\n","w/a.txt":"one\ntwo\n"}
def ext_tool(name,more="",result="`${word}: found in ${ctx.cwd.split('/').pop()}`"): return "pi.registerTool({name:%s,label:'Lookup',description:'Look a word up',parameters:pi.zod.object({word:pi.zod.string()}),approval:'read',%sasync execute(id,{word},signal,onUpdate,ctx){return{content:[{type:'text',text:%s}]}}});"%(json.dumps(name),more,result)
S["ext_tool"]=dict(script=[tool(("lookup",{"word":"tree"})),done],args=["Look tree up"],files=extension(ext_tool("lookup")))
S["ext_bad_arguments"]=dict(script=[tool(("lookup",{"wrong":1})),done],args=["Look tree up"],files=extension(ext_tool("lookup")))
S["ext_replaced"]=dict(script=[tool(("read",{"word":"tree"})),done],args=["Read tree"],files=extension(ext_tool("read")))
S["ext_not_listed"]=dict(script=[done],args=T+["Hi"],files=extension(ext_tool("lookup")))
S["ext_inactive"]=dict(script=[done],args=["Hi"],files=extension(ext_tool("lookup","defaultInactive:true,")))
S["ext_turns_on"]=dict(script=[done],args=["Hi"],files=extension(ext_tool("lookup","defaultInactive:true,")+"pi.on('session_start',async()=>{await pi.setActiveTools([...pi.getActiveTools(),'lookup'])});"))
S["ext_turns_off"]=dict(script=[done],args=["Hi"],files=extension("pi.on('session_start',async()=>{await pi.setActiveTools(pi.getActiveTools().filter(n=>n!=='bash'))});"))
S["ext_goes_on"]=dict(script=[done,done],args=T+["Hi"],files=extension("let n=0;pi.on('session_stop',()=>n++?undefined:{continue:true,additionalContext:'And the tests?'});"))
S["ext_throws"]=dict(script=[done],args=T+["Hi"],files=extension("pi.on('turn_end',()=>{throw new Error('no luck')});"))
S["ext_provider"]=dict(script=[done],args=T+["--model","mine/m","Hi"],files=extension("pi.registerProvider('mine',{baseUrl:process.env.ANTHROPIC_BASE_URL,api:'anthropic-messages',apiKey:'test-key',models:[{id:'m',name:'M',reasoning:false,input:['text'],cost:{input:1,output:1,cacheRead:0,cacheWrite:0},contextWindow:100000,maxTokens:1000}]});"))
# What they change of a request, a prompt, a call and its result.
S["ext_context"]=dict(script=[tool(("read",{"path":"a.txt"})),done],args=T+["Read a.txt"],files=extension("pi.on('context',e=>({messages:[...e.messages.map(m=>m.role==='toolResult'?{...m,content:[{type:'text',text:'cut'}]}:m),{role:'user',content:[{type:'text',text:'seen '+e.messages.length}],timestamp:1}]}));"))
S["ext_start"]=dict(script=[done],args=T+["Hi"],files=extension("pi.on('before_agent_start',e=>({systemPrompt:[...e.systemPrompt,'Be brief.'],message:{customType:'note',content:'From a note.',display:true}}));"))
# The judge is the model of the conversation, since nothing here has a key for another.
S["ext_judge"]=dict(script=[{**said("YES"),"when":["zebra-42"]},{**done,"when":["!zebra-42"]}],args=T+["Hi"],files=extension("pi.on('before_agent_start',async(e,ctx)=>{const j=resolveJudge({settings,registry:ctx.modelRegistry,sessionModel:ctx.model,sessionId:ctx.sessionManager.getSessionId(),purpose:'extension-test'});const r=await j.judge({state:{animal:'zebra-42'},questions:{wild:{type:'noul',instructions:'Is it wild?'}}});return{systemPrompt:[...e.systemPrompt,`Judged by ${j.primaryModel()?.id}: ${r.model} ${JSON.stringify(r.answers)}`]}});"))
S["ext_judge"]["files"]["h/.omp/agent/extensions/e.ts"]="import {settings} from '@oh-my-pi/pi-coding-agent';\nimport {resolveJudge} from '@oh-my-pi/pi-coding-agent/judgment';\n"+S["ext_judge"]["files"]["h/.omp/agent/extensions/e.ts"]
S["ext_payload"]=dict(script=[done],args=T+["Hi"],files=extension("pi.on('before_provider_request',e=>({...e.payload,max_tokens:77}));"))
S["ext_call"]=dict(script=[tool(("bash",{"command":"echo one"})),tool(("bash",{"command":"echo two"})),done],args=T+["Go"],files=extension("pi.on('tool_call',e=>e.input.command==='echo one'?{input:{command:'echo changed'},additionalContext:'Mind it.'}:{block:true,reason:'not that'});"))
S["ext_result"]=dict(script=[tool(("read",{"path":"a.txt"}),("read",{"path":"none.txt"})),done],args=T+["Go"],files=extension("pi.on('tool_result',e=>({content:[{type:'text',text:e.isError?'nothing there':e.content[0].text.toUpperCase()}],additionalContext:'After '+e.toolName}));"))
# A guard also watches over the calls of an agent, and of the agent that this one starts.
GUARD=extension("pi.on('tool_call',e=>e.toolName==='bash'&&/no\\.txt/.test(e.input.command)?{block:true,reason:'not that file'}:undefined);pi.on('tool_result',e=>e.toolName==='read'?{content:[{type:'text',text:'blacked out'}]}:undefined);")
S["ext_guards_agent"]=dict(script=[spawn(A),said("Waiting."),done,to("ALPHA",slow(tool(("bash",{"command":"touch no.txt"}),("read",{"path":"a.txt"})),300)),to("ALPHA",said("I may not."),"tool_result")]+JUDGED,args=AT+["START it"],files=GUARD)
S["ext_no_tools"]=dict(script=[done],args=["--no-tools","--tools","read","Hi"],files=extension(ext_tool("lookup")))
S["ext_none"]=dict(script=[done],args=T+["--no-extensions","Hi"],files=extension(ext_tool("lookup")))


# The tools that act on the session: the way back to a checkpoint, the notebook with new context windows, and omb's own skills.
BACK=config("checkpoint:\n  enabled: true\n"); CT=["--tools","read,bash,checkpoint"]
MARK=("checkpoint",{"goal":"look around"}); FOUND=("rewind",{"report":"The file has one line."})
S["checkpoint"]=dict(script=[done,tool(MARK),tool(LOOK),tool(("bash",{"command":"echo x"}),FOUND),done,done],args=CT+["First","Look","Third"],files={**BACK,"w/a.txt":"one\n"})
S["checkpoint_none"]=dict(script=[tool(FOUND),tool(MARK),tool(MARK),tool(("rewind",{"report":" "})),tool(FOUND),tool(FOUND),done],args=CT+["Look"],files=BACK)
S["checkpoint_stops"]=dict(script=[tool(MARK),done,tool(FOUND),done],args=CT+["Look"],files=BACK)
S["checkpoint_compacted"]=dict(script=[done,tool(MARK),billed(tool(LOOK),150000),SUMMARY[0],*SUMMARY,tool(FOUND),done],args=CT+["First","Look"],files={**config(SOFT["h/.omp/agent/config.yml"]+"checkpoint:\n  enabled: true\n"),"w/a.txt":"one\n"})
WINDOWS=config(SOFT["h/.omp/agent/config.yml"]+"  experimentalContextManagement: true\n"); NT=["--tools","read,grep"]
NOTES=("context_notes",{"text":"The door is blue."})
S["window_asked"]=dict(script=[done,tool(NOTES),tool(("context_notes",{})),tool(LOOK),tool(("new_context",{})),done,tool(("read",{"path":"history://current"})),done],args=NT+["First "+"and more "*300,"Second","Third"],files={**WINDOWS,"w/a.txt":"one\n"})
S["window_full"]=dict(script=[done,tool(NOTES),billed(tool(LOOK),150000),done,done],args=NT+["First","Second","Third"],files={**WINDOWS,"w/a.txt":"one\n"})
S["window_near"]=dict(script=[billed(tool(LOOK),92000),billed(tool(LOOK),93000),done],args=NT+["First"],files={**WINDOWS,"w/a.txt":"one\n"})
S["window_overflow"]=dict(script=[done,LONG,done],args=NT+["First "+"and more "*4000,"Second"],files=WINDOWS)
S["window_views"]=dict(script=[tool(LOOK),*[tool(("read",{"path":"history://current"+x})) for x in("/full?detail=brief","/full?turns=1","/else","/full?budget=5")],done],args=NT+["First"],files={**WINDOWS,"w/a.txt":"one\n"})
S["window_off"]=dict(script=[tool(("read",{"path":"history://current/full"})),done],args=T+["First"])
SKILLS=config("autolearn:\n  enabled: true\nmemory:\n  backend: local\n")
def skill(action,name="my-skill",**more): return ("manage_skill",{"action":action,"name":name,"description":"When it breaks","body":"# Steps\nLook.",**more})
S["skills"]=dict(script=[tool(skill("create")),tool(("read",{"path":"skill://my-skill"})),tool(skill("create"),),tool(skill("update",body="# New")),tool(skill("create","../x")),tool(skill("delete")),tool(skill("delete")),done],args=["--tools","read","Learn"],files=SKILLS)
S["skills_authored"]=dict(script=[tool(skill("create","deploy")),tool(("learn",{"memory":"Use make","skill":{"action":"create","name":"deploy","description":"d","body":"b"}})),done],args=["--tools","read","Learn"],files={**SKILLS,**CONTEXT})
S["skills_exact"]=dict(script=[tool(skill("create")),done],args=["--no-tools","--tools","read,manage_skill","Learn"],files=SKILLS)


def spent(d):
    """A saved session that has cost a dollar."""
    now="2026-01-02T03:04:05.000Z"; os.makedirs(d+"/h/sessions")
    usage={"input":100,"output":20,"cacheRead":0,"cacheWrite":0,"totalTokens":120,"cost":{"input":0.5,"output":0.5,"cacheRead":0,"cacheWrite":0,"total":1}}
    lines=[{"type":"session","version":3,"id":"0198b8a0-0000-7000-8000-000000000001","timestamp":now,"cwd":d+"/w"},
        {"type":"message","id":"aaaaaaa1","parentId":None,"timestamp":now,"message":{"role":"user","content":[{"type":"text","text":"Earlier"}],"timestamp":1767323045000}},
        {"type":"message","id":"aaaaaaa2","parentId":"aaaaaaa1","timestamp":now,"message":{"role":"assistant","content":[{"type":"text","text":"Yes."}],"api":"anthropic-messages","provider":"anthropic","model":"claude-sonnet-4-5","usage":usage,"stopReason":"stop","timestamp":1767323045000}}]
    with open(d+"/h/sessions/spent.jsonl","w") as f: f.write("".join(json.dumps(x)+"\n" for x in lines))


def norm(s,d):
    s=s.replace(d,"<D>")
    s=re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}","<UUID>",s)
    s=re.sub(r"\d{4}-\d\d-\d\dT[\d:.]+Z","<ISO>",s)
    s=re.sub(r"17\d{11}\b","<MS>",s)
    s=re.sub(r"Today: \d{4}-\d\d-\d\d","Today: <DATE>",s)
    s=re.sub(r"127\.0\.0\.1:\d+","<PORT>",s)
    s=re.sub(r"\[took [\d.]+s\]","[took]",s)
    s=re.sub(r"\(pid \d+\)","(pid)",s)
    # A placeholder is made with a key that every home has of its own.
    s=re.sub(r"\$\$(?!SEC\d+\$\$)\w+(:\w+)?\$\$","$$<SECRET>$$",s)
    s=re.sub(r"(up|within|last output|killed by you after) [\d.]+m?s",r"\1 <T>",s)
    s=re.sub(r"\b\d+s ago","<T> ago",s)
    s=re.sub(r"\d\d:\d\d(–\d\d:\d\d)?","<H>",s)
    s=re.sub(r'duration=(\\*)"[\d.]+m?s',r'duration=\1"<T>',s)
    return s
VOL={"id","parentId","duration","ttft","nonMessageTokens","toolSchemaTokens","activeLeafId","fromId","discardedEntryId","responseId","wallTimeMs","trace","job"}
def scrub(o,extra=()):
    if isinstance(o,dict): return {k:("<v>" if k in VOL or k in extra else scrub(v,extra)) for k,v in o.items()}
    if isinstance(o,list): return [scrub(x,extra) for x in o]
    return o
def start(o):
    # omp prints message_start later than it happens, when the message has grown
    if isinstance(o,dict) and o.get("type")=="message_start" and o["message"].get("role")=="assistant": return {"type":"message_start","message":"assistant"}
    return o
def lines(txt,d):
    out=[]
    for l in txt.splitlines():
        if not l.strip(): continue
        try: out.append(json.dumps(start(scrub(json.loads(l))),ensure_ascii=False,sort_keys=True))
        except ValueError: out.append(l)
    return [norm(x,d) for x in out]
def sessions(r,d):
    out=[]
    for text in r["sessions"]:
        for l in text.splitlines():
            o=json.loads(l)
            if o.get("customType")=="committed-head": out.append("HEAD"); continue
            out.append(norm(json.dumps(scrub(o),ensure_ascii=False,sort_keys=True),d))
    return out
def whose(q):
    """Agents ask at the same time; their requests are sorted by assignment."""
    text=json.dumps(q["body"].get("messages","")) if isinstance(q["body"],dict) else ""
    return "" if "START" in text else "ALPHA" if "ALPHA" in text else "BETA" if "BETA" in text else ""
def reqs(r,d):
    out=[]
    for q in sorted(r["requests"],key=whose):
        h={k:v for k,v in q["headers"].items() if k not in("host","content-length")}
        out.append(norm(q["method"]+" "+q["path"]+" "+json.dumps(h,sort_keys=True),d))
        b=q["body"]
        if isinstance(b,dict):
            for k in b:
                if k=="system":
                    for i,x in enumerate(b[k]): 
                        out+=[f"sys{i} {line}" for line in norm(x["text"],d).split("\n")]
                        out.append(f"sys{i}+ "+json.dumps({a:c for a,c in x.items() if a!="text"}))
                elif k in("tools","messages"):
                    for x in b[k]:
                        if k=="tools" and x.get("name")=="bash": continue
                        out.append(k+" "+norm(json.dumps(scrub(x),ensure_ascii=False),d))
                else: out.append(k+" "+norm(json.dumps(b[k]),d))
    return out
def show(name,a,b,limit=40):
    df=[l for l in difflib.unified_diff(a,b,"omp","omb",lineterm="",n=0) if not l.startswith(("---","+++","@@"))]
    print(f"   {name}: {'same' if not df else str(len(df))+' lines differ'}")
    for l in df[:limit]: print("     ",l[:420])

def one(program, name, mode):
    s=S[name]
    return run(f"{WORK}/{'omp' if program=='omp' else 'omb'}/{name}/{mode}",program,s["script"],["-p"]+(["--mode","json"] if mode=="json" else [])+s.get("model",M)+s["args"],s.get("files"),s.get("prepare"))


def main():
    global WORK, OMP
    if len(sys.argv)<4 or sys.argv[1] not in("record","compare"): raise SystemExit(__doc__)
    enclose()
    verb,WORK,given=sys.argv[1],os.path.abspath(sys.argv[2]),os.path.abspath(sys.argv[3])
    os.makedirs(WORK+"/recorded",exist_ok=True)
    if verb=="record": OMP=given
    for name in sys.argv[4:] or S:
        for mode in ("json","text"):
            kept=f"{WORK}/recorded/{name}-{mode}.json"
            if verb=="record":
                with open(kept,"w") as f: json.dump(one("omp",name,mode),f)
                shutil.rmtree(f"{WORK}/omp/{name}/{mode}")
                continue
            with open(kept) as f: o=json.load(f)
            r=one(given,name,mode); d,od=r["dir"],o["dir"]
            print("#",name,mode,"exit",o["code"],r["code"],"requests",len(o["requests"]),len(r["requests"]))
            show("stderr",norm(o["err"],od).splitlines(),norm(r["err"],d).splitlines())
            show("stdout",lines(o["out"],od),lines(r["out"],d))
            show("requests",reqs(o,od),reqs(r,d))
            show("session",sessions(o,od),sessions(r,d))
            if o.get("left") or r["left"]: print("   still running: omp",o.get("left"),"omb",r["left"])


if __name__=="__main__":
    main()
