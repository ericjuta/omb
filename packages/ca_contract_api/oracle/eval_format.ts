/**
 * Records how upstream lays out the code cells of `eval`.
 *
 * <omb>/scripts/offline .. bun eval_format.ts <omb>/packages/ca_contract_api/fixtures [programs of each language] [seed]
 */
import "./scratch_only";
import { formatEvalCodeForDisplay, formatJavaScriptForDisplay, formatPythonForDisplay } from "@oh-my-pi/pi-coding-agent/tools/eval-format/index";
import { Calls, Dice } from "./calls";

const out = process.argv[2]!;
const count = Number(process.argv[3] ?? 700);
const dice = new Dice(Number(process.argv[4] ?? 11));
const calls = new Calls();

const both = [
	"", " ", "  ", "\t", " \t ", "\n", "\n", "\r\n", "\r", "\n    ", "\n\t", "\n  ", "\n        ", "\u00a0", "\u2028", "\ufeff", "\u3000", "\u0085", "\v", "\f", "é", "日本", "😀", "x", "y", "foo", "a.b", "f(x)", "1", "0x1F", "1.5e3", ",", ", ", ".", ":", ": ", ";", "; ", "(", ")", "[", "]", "{", "}", "()", "[]", "{}", "=", " = ", "==", "+", "-", "*", "/", "%", "&", "|", "^", "<", ">", "!", "?", "@", "~", "\\", "'", '"', "'a b'", '"it\'s"', "'\\''", '"\\\\"', "'é😀'", "'{'", '"}"', "'// no'", '"# no"', "return ", "await ", "if", "else", "for", "while", "try", "finally", "with", "class", "in", "print", "async ", "await",
];
const js = [
	"`", "`a`", "`${x}`", "`a${b+`c${d}`}e`", "`\n`", "`${{a:1}}`", "`\\``", "${", "`${/}/}`", "`${a / b}`", "//", "// c {\n", "/*", "*/", "/* c */", "/* a\nb */", "/re/g", "/[/]}/u", "/\\//", "=>", " => ", "() => {", "(a,b)=>{", "async()=>", "function f(a,b){", "class A extends B{", "switch(x){case 1:", "default:", "for(let i=0;i<9;i++){", "for await(const x of y)", "for(;;)", "if(a&&b){", "}else{", "} else if(", "}catch(e){", "}finally{", "do{", "}while(x)", "while(x)", "===", "!==", "!=", "**=", "**", "&&", "||", "??", "&&=", "||=", "??=", "++", "--", "+=", "-=", "*=", "/=", "%=", "?.", "?:", "...", "const ", "let x=", "var ", "return{", "throw ", "yield ", "typeof ", "new ", "void ", "delete ", "of ", "instanceof ", "extends ", "case ", "catch", "switch", "do", "function", "function*", "const o={a:1,b:'x',", "{a:1,b:[1,2],c:{d:3}}", "{a,b,}", "{...p,q}", "f({a:1})", "a?b:c", "x!", "-1", "!a", "Map<K,V>", "$", "_", "$x", "constructor", "aLongIdentifierNameForWidth", "'a rather long text to make a line pass the limit'", "key: 'value', ", "日本: 1, ", "i++", "e", "el", "ca", "fin",
];
const python = [
	"def f(a,b):", "def f(a):return a", "class A:", "class A", "if x:", "if x: ", "elif y:", "else:", "else :", "for i in x:", "while x:", "try:", "except E as e:", "except:", "finally:", "with a as b:", "match x:", "case 1:", "case _: ", "match", "case", "async def f():", "async for x in y:", "async with a:", "async  \tdef g():", "async", "elif", "except", "def", "pass", "pass;", "x=1;y=2", "x:int=1", ":=", "if (y:=1):", "lambda x:x", "{'a':1}", "[1:2]", "x[1:2]", "'''", '"""', "'''a\nb'''", '"""doc"""', "f'{x:2}'", "# c", "# c\n", " # c: d\n", "\\\n", "return x", "raise", "->", "print(1)", "@dec\n", "if x: # c\n", "with(", "foo(a,\nb)", "[\n1,\n]", "%time x", "!ls", "\n\n", "elsewhere", "iff", "_if", "if1:", "try :\n", "else:pass",
];
const programs: { js: string[]; python: string[] } = {
	js: [
		"const data=await tool.read({path:'a.ts',limit:20});for(const x of data){if(x.ok&&!x.done){console.log(`${x.name}: ${x.items.map(i=>i.id).join(',')}`)}else{throw new Error('no')}}\nreturn{a:1,b:{c:[1,2,3],d:'a long text that makes the line pass the limit of a hundred units'},e};",
		"try{await run()}catch(e){log(e)}finally{done()}\nconst re=/a[/{]b/g, y=x/2/3; // tail {\n/* block\n   comment */ do{i++}while(i<10);switch(k){case 1:break;default:x=a?b:c?d:e}",
		"const o={\n  a:1,\n  f(){return 1},\n  g:()=>({x:1,y:2}),\n};\nconst {a,b:{c}}=o;class A extends B{#p=1;static m(){return{...this}}}\nlabel:for(;;){break label}",
		"await Promise.all([{name:'première',url:'https://example.com/a//b'},{name:'日本語 text',url:\"x\"},{name:'😀😀',v:-1,w:+2,z:a- -b}].map(async({name,url})=>{const r=await fetch(url,{headers:{accept:'text/plain'},method:'POST',body:JSON.stringify({name,url,more:[1,2,3]})});return r.text()}))",
		"x={a:1, // note\nb:2};y={/* c */};z={ };w={,};v={a:`one\ntwo`};u={'}':1,\"{\":2};t=a?.b??{c:1}",
	],
	python: [
		"import os,sys\ndef f(a,b=1):return a+b\nclass A(B):x:int=1;y={'a':1,'b':[1,2]}\nif x:print(1);print(2)\nelif y:pass\nelse:\n  for i in range(3):\n    if i:continue\n    else:break\n  else:done()\n",
		"try:\n\tx=foo(a,\n\tb,[\n1,2],{'k':v})\nexcept (A,B) as e:raise\nfinally:close() # end: now\nwith open('a') as f, g() as h:s=f.read()[1:2]\n",
		"async def main():\n  async with s.get(u) as r:\n    async for l in r:print(l)\nmatch v:\n  case {'a':1}:one()\n  case [x,*_] if x:two()\n  case _:three()\n",
		"s='''a: b\n  c''';t=\"it's: \\\"q\\\"\"\nd=lambda x:x+1\nwhile(n:=n-1):x=f'{n:>3}' # é 日本 😀\n@dec\ndef g(\n  a:int,\n  b:str='x',\n)->None:\n    \"\"\"doc: x\"\"\"\n    return{\n      'a':1}\n",
		"if a:if b:if c:x=1\nelse:y=2\nfor x in y:\r\n  try:z()\r\n  except:pass\r\n  else:w()\r\ntry : # why\n  a\nelse :b\nx = 1 if y else 2\n",
	],
};

calls.call("js", formatJavaScriptForDisplay, "");
calls.call("python", formatPythonForDisplay, "");
for (const text of ["%time\nif x:pass", " \n\t%%sh\nls", "\u00a0%x{", "x%y", "", "if x:pass", "if(x){y}"]) {
	calls.call("eval", formatEvalCodeForDisplay, text, "js");
	calls.call("eval", formatEvalCodeForDisplay, text, "python");
}
for (const [name, run] of [["js", formatJavaScriptForDisplay], ["python", formatPythonForDisplay]] as const) {
	const own = name === "js" ? js : python;
	for (const text of programs[name]) {
		// What streams in: a program is laid out again for every beginning of it.
		const letters = Array.from(text);
		const step = count > 700 ? 1 : 9;
		for (let n = letters.length; n > 0; n -= step) calls.call(name, run, letters.slice(0, n).join(""));
	}
	for (let i = 0; i < count; i++) {
		let text = "";
		const most = dice.pick([3, 8, 8, 20, 20, count > 700 ? 120 : 30]);
		const mix = dice.pick([2, 4, 4, 8]);
		for (let n = dice.below(most) + 1; n > 0; n--) text += dice.below(mix) === 0 ? dice.pick(both) : dice.below(40) === 0 ? dice.pick(name === "js" ? python : js) : dice.pick(own);
		if (dice.below(12) === 0) {
			const letters = Array.from(dice.pick(programs[name]));
			const at = dice.below(letters.length);
			text = letters.slice(0, at).join("") + text + letters.slice(at + dice.below(6)).join("");
		}
		calls.call(name, run, text);
	}
}
await calls.write(`${out}/eval_format.txt`);
