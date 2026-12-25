# omb_ca_settings_view

Three screens of the interactive mode, as ports of omp's:

- `SettingsView`, `/settings`: all settings in pages and sections, a search over them, and an editor for each kind of value.
- `ProvidersView`, `/providers`: the providers to sign in to, as in omp's `/setup providers`.
- `RolesView`: which model each role has, what is tried when a model fails, and the order of the key for the next model.

`PARITY.md` lists what differs.

It knows nothing of the terminal or the program: it depends on `omb_tui` for its looks and on `omb_ca_settings` and `omb_ca_models` for the settings and models.

## Use it

```blood
let facts = omb_ca_settings_view.read_settings_facts(scope, extras)
let view_ = omb_ca_settings_view.SettingsView.new(facts, keymap, screen_number)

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
| `Save { id, key, value }`, `Reset { id, key }` | calls `carry_out` and gives the answer to `answered`. After a theme was saved it draws in the theme of the settings |
| `AskSecret { id, key, label }` | asks for the secret under this label in the form of a login, never on this screen, calls `save_secret` with the text and gives the answer to `answered`. An empty text changes nothing and has no answer, as leaving the form |
| `ShowTheme(Some(name))` | draws omb in this theme until the next wish |
| `ShowTheme(None)` | draws in the theme of the settings again |

The screen shows a new value at once and corrects it with the answer. Only a text field waits: it stays open until the answer comes, with the error if there is one. Escape leaves it at any time. Every `Save` and `Reset` needs its answer: until that to the last one for a setting has come, the screen keeps its own value for it. `id` goes from the wish into the answer. It holds the number of the screen, so that a late answer to a closed screen changes nothing in the next one. Give each screen another number.

`SettingsExtras` has what the settings do not know: the themes, the levels of the model in use, the providers, the status line as plain text, and choices that exist only while omb runs (`choices`, by the id of the setting: `composer.shape`, `todo.backend`, `live.inputDevice`, `live.outputDevice`). A menu whose choices are missing says "No items". When any of this changes while the screen is open, call `refresh`.

## What a change touches

Only the user's settings file, through `SettingsStore.set` and `unset`. Nothing here opens a file itself.

- The project's files and those of `--config` are never written. When one of them sets a value, the screen says so, and says after a change that it does not count yet.
- `carry_out` waits until the file is written. If the file was broken in the meantime, the store moves it aside and nothing is written over it; the screen shows the error.
- A rule that a file asks to loosen while omb runs (`SettingsStore.held_rules`) is named with its setting. What the user changes here counts at once.
- Delete takes a setting out of the user's file whenever the file has it, also when another file wins or the rule is held. If another file still asks for the looser rule, the screen says so.

## Secrets

The value of a secret never leaves the store. The screen only knows whether there is one, and draws eight dots for it. It has no field for secrets: Enter gives the wish `AskSecret`, and Delete removes the saved one. When `save_secret` fails it says so in fixed words, because a check could repeat the text.

An address with a user, a password, a query or a fragment is shown without these parts and is asked for like a secret. When a password with `/`, `?` or `#` in it may have cut the host short, only the scheme is shown; that is so for every address with an `@` behind the host. In a command, such as `images.urls.command`, only a login in an address hides what follows it; `@{file}`, `?` and `#` do not. An address typed with such parts is not saved: the screen asks for it again with `AskSecret`. Of `stream.redactPatterns` the list shows only the number; its editor has the patterns.

All texts from files, providers and answers are cleaned of escape sequences before they are drawn.


## Providers

```blood
let view_ = omb_ca_settings_view.ProvidersView.new(logins, disabled_providers, keymap, credentials_file, screen_number)
match view_.key(key, width, height) {
    .Taken => {},
    .Closed => close(),
    .SignIn { id, provider } => { let end = login(provider); view_.signed_in(id, provider, end, logins_now()) },
}
```

The program runs the login with its own form and says how it ended: `Done`, `Failed(why)` or `Cancelled`. `why` must not repeat what the user has typed: pass the text that `without_hidden` makes of the error, never `e.message`. No key or token comes to the screen. While a login runs, Enter does nothing, so the program must call `signed_in` for every `SignIn`, also when it could not start the login.

A `ProviderLogin` comes from `omb_ai_auth.LoginProviderInfo`, of those that `is_login_listed` allows, unavailable ones too: the screen says why they cannot be chosen. `reason` is `omb_ai_auth.login_refusal(id)`; without one the screen says that the provider is not available in this environment. `provider_name` is `omb_catalog.provider_display_name(id)`, `is_stored` tells whether there are credentials of `store_as` or else `id`, and `origin` is where the key in use for `id` comes from (`AuthSource`).

## Model roles

```blood
let sources = RoleSources { scope: scoped_models, at: now_ms }
let view_ = omb_ca_settings_view.RolesView.new(omb_ca_settings_view.read_role_facts(scope, sources)?, keymap, screen_number)
match view_.key(key, height) {
    .Taken => {},
    .Closed => close(),
    .Wish(wish) => match omb_ca_settings_view.carry_out_role(scope, wish, sources) {
        .Done(answer) => view_.answered(answer),
        .Switch(change) => { let end = switch_session(change); view_.answered(omb_ca_settings_view.finish_role(scope, change, end, sources)) },
    },
}
```

The role `default` is the model that the session runs on. So `carry_out_role` writes nothing for it, but asks the program to give the session `selector` and `level` first, for this session only. `finish_role` writes the role when the end is `Done`. After a role was cleared there may be a `Switch` too, to the model that another file names; with `only_if_other` it is needed only when the session runs on another one.

Carry out one wish of a role at a time across all screens, from `carry_out_role` to the end of `finish_role`: a screen that is closed and opened again knows nothing of a change that still runs. After each one call `refresh` on the screen that is open then. Call it too when settings or models change.

Every wish needs its answer: until then the screen takes only Escape, which closes it. `scope` holds the models of `--models`, and `user_file` the name for the user's settings file in messages.

An answer with `is_done` may still have an `error`: the change is written, but another settings file decides.

## Tests

`oracle/screens.ts` records pictures and changes of upstream's own window for a list of keys. `screen_tests` gives the same keys to this one and compares every row. `oracle/providers.ts` and `providers_tests` do the same for the providers, `oracle/roles.ts` and `roles_tests` for the roles.
