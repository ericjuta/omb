# omb_tui

The terminal interface of omb, a port of upstream `packages/tui`. A program describes its screen once. A Tern terminal draws that description itself; for any other terminal `omb_tui` paints it into rows.

This page is for anyone who writes interface code. `PARITY.md` lists what differs from upstream and what is still missing.

## The model

Upstream builds JSX nodes once and lets signals update them. Blood has neither JSX nor stored closures, so here the state is an ordinary struct and the screen is a function of it:

1. `view` reads the state and declares nodes: `fn Composer.view(c: Composer, mut ui: omb_tui.Ui)`.
2. `Ui` compares each declared node with the one that was there before. Nodes stay in memory between draws, and only real differences are marked.
3. `on` receives an event, changes the state and says whether it handled the event: `fn Composer.on(mut c: Composer, move event: omb_tui.Event) -> bool`.
4. After an event, `view` runs again.

There is nothing to subscribe to, no dirty flag to set and nothing to clean up. A changed state cannot be forgotten, except in three places where the code itself says what it depends on:

- `deps` of `ui.each`: a body that reads anything besides its item, and does not name it there, shows the old value until the item changes.
- `memo` of a container: its children stay as they were for as long as the number does.
- Painters: a block is painted again when its node, a node inside it, the theme, or something it asked `cx` for changes. A painter that takes a fact from anywhere else keeps the old rows.

The test harness looks for all three (see [Tests](#tests)).

## A component, before and after

Upstream:

```tsx
export function Composer(props: { model: ComposerModel }): JSXNode {
	const m = props.model;
	return (
		<col key="composer" role={() => (m.shell() ? "omp.editor.bash" : "omp.editor")}
			onAction={act => { if (act === "submit") m.submit(); }}
			onKey={key => { if (key.id !== "enter") return false; m.submit(); return true; }}>
			<Show when={m.busy}><spinner key="busy" /></Show>
			<editor key="input" ref={node => { m.field = node; }} text={m.text} cursor={m.cursor}
				onEdit={event => m.edit(event)} />
			<For each={m.chips}>{chip => <card key={chip.id} role="omp.composer.chip" head={chip.name}
				onToggle={() => m.open(chip.id)} />}</For>
		</col>
	);
}
```

omb:

```blood
@derive(omb_tui.Act)
enum Msg { Bar, Input, Chip { id: str } }

pub struct Composer { text: str, cursor: u64, busy: bool, shell: bool, chips: Vec<Chip> }

pub fn Composer.view(c: Composer, mut ui: omb_tui.Ui) {
    ui.col(key: "composer", role: if c.shell { "omp.editor.bash" } else { "omp.editor" }, on: Msg.Bar.act()) { mut ui =>
        if c.busy { ui.leaf(.Spinner(.None), key: "busy") }
        ui.editor(c.text, omb_wire.TspEditorProps { cursor: .Some(c.cursor.to_f64()) }, ref: omb_tui.ref("composer"), on: Msg.Input.act())
        for chip in c.chips {
            ui.leaf(.Card(.Some(Box.new(omb_wire.TspCardProps { head: .Some(.Text(chip.name.clone())) }))),
                key: chip.id.clone(), role: "omp.composer.chip", on: Msg.Chip { id: chip.id.clone() }.act())
        }
    }
}

pub fn Composer.on(mut c: Composer, move event: omb_tui.Event) -> bool {
    match Msg.read(event.act) {
        .Some(.Input) => match event.what {
            .Edit(e) => e.apply(mut c.text, mut c.cursor),
            _ => false,
        },
        .Some(.Bar) => match event.what {
            .Key(k) => { if k.id == "enter" { c.submit(); true } else { false } },
            .Action { name, .. } => { if name == "submit" { c.submit(); true } else { false } },
            _ => false,
        },
        .Some(.Chip { id }) => match event.what {
            .Toggle { .. } => { c.open(id); true },
            _ => false,
        },
        .None => false,
    }
}
```

Match the message first and write out every one of its cases. A message that is added later then does not compile until it is handled. A `_` over messages hides it, so it belongs only in the match over `event.what`.

| Upstream | Here |
|---|---|
| `signal`, `computed`, `effect`, `batch`, `untrack` | a field; a function; code in `on`; nothing |
| `<Show>`, `<Switch>`, `<For>` | `if`, `match`, `for` |
| `<For>` over the transcript | `List` and `ui.each` |
| `onEdit={..}`, `onAction={..}` | `on: Msg.Input.act()` and one `match` in `on` |
| `ref={node => ..}`, `surface.focus(node)` | `ref: ref("composer")`, `ui.focus(ref("composer"))` in `view` |
| `defineRolePainter`, `defineRoleWidget` | an arm of the application's `Looks` layer |
| `term={..}` | `term: omb_tui.term(BashTerm { .. })`, read with `ui.term<BashTerm>(id)` |
| `createContext` | a parameter |

## Rules

**Attributes** go by name after the content: `ui.text("ready", key: "state", tone: .Some(.Muted))`. `At` lists them. The rarer ones are in `common`.

**Kinds.** `text`, `md`, `col`, `row` and other common kinds have their own functions. Every kind can be declared with `ui.leaf(el, ..)` or `ui.node(el, ..) { .. }`, where `el` is the typed `omb_wire.TspElement`.

**Identity.** Siblings are matched by kind, then by `key`, or by their order when they have none. Give a `key` to anything that can move or that appears among siblings of its kind. A kept node keeps its scroll position, its undo of kills and its Tern element.

**Long lists.** Hold the blocks of a transcript in a `List<T>`. `list.edit(i) { mut b => .. }`, `push`, `insert` and `remove` record what they change, and `ui.each(list, deps) { mut ui, block => block.view(mut ui) }` looks only at that. The body declares exactly one node. If it reads anything besides the item, pass a number that changes with it as `deps`. `list.settle(i)` marks a block final, so a plain terminal may move it to its scrollback.

**Memo.** `ui.col(memo: rev) { .. }` skips the body while `rev` stays the same. Use it only where a measurement asks for it; a normal draw takes microseconds.

**Events** go to the nearest node with an `on`, then outwards until a component returns true. Keys do the same from the focused node; if nobody takes one, the field or list there uses it and sends the resulting `Edit` or `Select` the same way. What belongs to no component comes with an empty `act`: every report of the terminal before it goes anywhere (`What.Before`; `true` keeps it from the rest), a key or paste that nothing took, and text that the user copied (`What.Copy`). `screen.take_refused()` names the acts of events that every component refused, for the log. Actions carry the full name of their enum, so `Msg.read` never reads another component's. A parent passes on what it does not know: `if c.picker.on(event.clone()) { return true }`.

**Focus** is part of the view: `ui.focus(ref("ask"))`. The last call in a draw counts, so an open dialog, drawn after the composer, wins and gives the keyboard back by not being drawn.

**Offsets** in edits and carets are bytes on character boundaries. The Tern renderer converts them to the UTF-16 units of the protocol.

**Time.** Spinners, clocks and shimmer need no timer: a painter that calls `cx.now()` is painted again on each tick, and only while it is visible. For a delay in the logic, keep the time in the state and give the screen the next one as its deadline.

**Async work.** One task owns the state and the screen. Others send it messages through a channel and wake the screen; the loop takes them before each draw:

```blood
while !app.done {
    while app.inbox.try_recv() is .Ok(message) { app.hear(move message) }
    screen.turn(mut app, app.deadline(), { app, mut ui => app.view(mut ui) }) { mut app, move event => app.on(move event) }
}
screen.finish()
```

The two callbacks may use the services of the function around them. Changes that arrive together become one frame. `turn` returns after each batch of input, when the deadline is over, and when a frame is due.

## Starting and ending

`Terminal.Process(env, options, prefix)` is the terminal of this process. It implements `Terminal`, which `Screen` uses, and `TerminalControl`, which the program uses for the title, the mouse, the cursor's shape, progress and notifications. `prefix` names this process in messages to the terminal, so two programs in one window do not mix them up.

```blood
provide { omb_tui.Terminal.Process(omb_tui.TermEnv.new(env), omb_tui.ProcessOptions { hello: omb_tui.tsp_hello(version) }, "omb-$pid") } {
    let screen = omb_tui.Screen.new(omb_tui.shipped_theme("dark") ?? omb_tui.plain_theme(), omb_tui.TermOptions { title: "omb", role: "omp.session" })
    // the loop above
    screen.finish()
}
```

The layer needs the terminal that `omb_utils` guards against stray output. Provide these around it, with the program's `Env`, `Os` and `Dirs`:

```blood
provide { std.os.Libc, omb_utils.DupSys, omb_utils.TerminalOutput.Live, omb_tui.Tmux.Live } { .. }
```

The layer asks the terminal what it can do, puts it into raw mode and gives everything back when it ends, also when the program crashes. `screen.lost` says that the terminal is gone; end the program then. `screen.suspend()` and `screen.resume()` lend the terminal to an editor.

The program may change `screen.backend.options` at any time; the next frame follows. `pictures` says how many pictures are drawn at once, `scrollbar`, `wheel_lines` and `paint` how the document looks and moves.

`ui.register_blob(bytes, mime)` keeps a picture and returns the name that `image` nodes show it by. `Paint.picture` draws one inside a look of the application.

## Tern

In a Tern pane `Screen` sends the tree and Tern draws it. The program does nothing for that. It sends the first frame before the terminal has answered the greeting, and falls back to rows if nobody answers within a second.

- In a view, `ui.is_native()` says who draws, `ui.supports(kind)` and `ui.has(feature)` what this Tern can do. Lists and memos are declared again when that changes. Outside, `screen` has the same questions.
- `screen.is_shown()` is true when Tern has acknowledged everything and a window shows it. An answer that must be the user's own waits for that.
- What a model or a file has written goes through `ui.markdown`. It keeps code blocks whole, and Tern cannot be made to load anything by it. `ui.md` is guarded too, but changes code that looks like a picture.
- Text in a `term` never reaches Tern. A view gives it nodes instead, or a `canvas`, whose painted rows it gets as they are.
- An overlay of the layer with `At.page` gets a surface of its own, with the role of the page.
- `ui.cover_document()` keeps the document where it is and shows another one in its place.
- A `settled` block of the document is forgotten here and may be dropped there. `screen.redescribe(node)` sends it again, `screen.renew()` says that the document is another one.
- An overlay or picker names the node it stands at with `ref("field").target()`, or by a path of keys from its own parent.

## Terminal looks

A painter turns a node into rows for a plain terminal:

```blood
fn paint_bash(ui: omb_tui.Ui, id: omb_tui.NodeId, mut cx: omb_tui.Paint) -> omb_tui.Block needs { omb_tui.Highlight, Looks } {
    let body = cx.paint(ui, ui.child(id, 0), cx.width - 4)
    let rows = [frame_row(ui.theme, row) for row in cx.block(body).rows]
    omb_tui.Block { rows }
}
```

The application chooses a painter by role in one place, its layer of the `Looks` service. Roles it leaves out get the look of their kind. A block is kept until something it was painted from changes: its node or a node inside it, the theme, and what it asked for: `cx.focused`, `cx.hovered`, `cx.now`, `cx.state`. A painter must read nothing else. `cx.remember` keeps something for the next time, such as the first row of a window.

`Looks.input` is the other half: what keys, pastes and the mouse do to a node with a look of its own. It sends the events that Tern would send.

## Tests

`TestScreen` runs components on the real renderer over a terminal in memory. A test module says once how its component is driven:

```blood
fn go(mut t: omb_tui.TestScreen, mut c: Composer, move steps: Vec<omb_tui.Step>) needs { omb_tui.Highlight, Looks, std.test.Asserts } {
    t.run(mut c, move steps, { c, mut ui => c.view(mut ui) }) { mut c, move event => c.on(move event) }
}

test "enter sends the draft" {
    provide { omb_tui.Looks.Plain } {
        let t = omb_tui.TestScreen.new(80, 24)
        let c = Composer { text: "", cursor: 0, busy: false, shell: false, chips: [] }
        go(mut t, mut c, [.Type("hello"), .Press("enter")])
        assert t.text() == [""] && t.cursor() == .Some(omb_tui.Cell { row: 0, col: 0 })
    }
}
```

After every step the harness draws the view again from nothing, and paints the frame again without anything it kept. A difference fails the test and names the node or the row. An event that every component refused fails it too. `run` takes a last argument that turns the comparison off and says why.

`TestScreen.new(80, 24, move tern_setup())` is a Tern pane. `t.talk(mut tern, ..)` runs the steps against a `FakeTern`, which keeps the document, refuses wrong operations and answers.

## Measured

A fullscreen screen of 120×50 over 2,500 blocks of Markdown (10,000 rows and more), one frame per change, from the changed state to the bytes for the terminal. The bytes are not written. Median time of a frame, on the same busy host within the same half hour: one run of a release build of omb, and the range over seven runs of upstream.

| Frame | Upstream | omb |
|---|---|---|
| Type a character | 45 to 57 µs | 29 µs |
| Scroll three rows | 33 to 39 µs | 30 µs |
| Add a word to the last block | 100 to 113 µs | 63 µs |
| Append a block | 741 to 1,122 µs | 44 µs |
| First frame | 163 to 708 ms | 54 ms |
