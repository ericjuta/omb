# omb_ca_settings_view

The screen of `/settings`: all settings in pages and sections, a search over them, and an editor for each kind of value. A port of omp's settings window. `PARITY.md` lists what differs.

It knows nothing of the terminal or the program: it depends on `omb_tui` for its looks and on `omb_ca_settings` for the settings.

## Use it

```blood
let facts = omb_ca_settings_view.read_settings_facts(scope, extras)
let view_ = omb_ca_settings_view.SettingsView.new(facts, keymap)

// for every key, with the height of the last picture
match view_.key(key, page) {
    .Taken => {},
    .Closed => close(),
    .Wish(wish) => if omb_ca_settings_view.carry_out(scope, wish, extras) is .Some(answer) { view_.answered(answer) },
}
let rows = view_.rows(width, height, theme)
```

`key`, `rows` and `answered` need no services, so the screen may live in another task than the settings. `read_settings_facts` and `carry_out` need `SettingsStore` and `Env`.

## Wishes

| Wish | What the program does |
|---|---|
| `Save { key, value }`, `Reset(key)` | calls `carry_out` and gives the answer to `answered`. After a theme was saved it draws in the theme of the settings |
| `ShowTheme(Some(name))` | draws omb in this theme until the next wish |
| `ShowTheme(None)` | draws in the theme of the settings again |

The screen shows a new value at once and corrects it with the answer. Only a text field waits: it stays open until the answer comes, with the error if there is one. Escape leaves it at any time.

`SettingsExtras` has what the settings do not know: the themes, the levels of the model in use, the providers, the status line as plain text, and choices that exist only while omb runs (`choices`, by the id of the setting: `composer.shape`, `todo.backend`, `live.inputDevice`, `live.outputDevice`). A menu whose choices are missing says "No items". When any of this changes while the screen is open, call `refresh`.

## What a change touches

Only the user's settings file, through `SettingsStore.set` and `unset`. Nothing here opens a file itself.

- The project's files and those of `--config` are never written. When one of them sets a value, the screen says so, and says after a change that it does not count yet.
- `carry_out` waits until the file is written. If the file was broken in the meantime, the store moves it aside and nothing is written over it; the screen shows the error.
- A rule that a file asks to loosen while omb runs (`SettingsStore.held_rules`) is named with its setting. What the user changes here counts at once.

## Secrets

The value of a secret never leaves the store. The screen only knows whether there is one. Its field starts with eight dots; Enter leaves the secret as it is, typing replaces it, and an emptied field removes it.

## Tests

`oracle/screens.ts` records pictures and changes of upstream's own window for a list of keys. `screen_tests` gives the same keys to this one and compares every row.
