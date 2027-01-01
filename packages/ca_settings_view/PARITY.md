# Parity of omb_ca_settings_view

Port of these parts of `packages/coding-agent` and `packages/tui` of omp 19.8.11, with the settings of 19.9.1. Fixtures were recorded from 19.8.11 with Bun 1.5.0.

| Upstream | Here | Checked by |
|---|---|---|
| `ui/overlays/settings/settings.tsx`, the keys of `tui/src/term/widgets/prefs.ts` | `settings_view`, `settings_rows` | `fixtures/screens.jsonl`: every row and every saved value after each step of 22 sequences of keys, in windows of 120×40, 80×24 and 60×30 |
| `ui/overlays/settings/provider-limits.tsx` | `provider_limits` | the same |
| `ui/overlays/settings/line-edit.ts` | `line_edit` | the same |
| `ui/overlays/settings/pages.ts` | `pages` | the same, without the sentences, which a terminal does not show |
| `config/settings-ui.ts` | `facts`, on top of `omb_ca_settings.settings_panel` | the same, and `screen_tests` |
| `ui/setup/scenes/sign-in.tsx`, `ui/overlays/pickers/oauth-selector.tsx` for signing in, `styles/setup/sign-in.ts`, `styles/pickers/oauth.ts` | `providers`, `providers_rows` | `fixtures/providers.jsonl`: rows, title, outcome and chosen provider after each step of 19 sequences of keys |
| `ui/overlays/pickers/model-hub-state.ts` and `styles/pickers/model-hub.ts` for the roles | `roles`, `roles_rows` | `fixtures/roles.jsonl`: rows, bottom strip, models and changes after each step of 22 sequences of keys, with the bundled models of five providers |
| `modes/model-browser-source.ts`, and `selector-controller.ts` for changes of roles | `roles_facts` | the same; the order of writing and changing the session by `roles_tests` alone |

## Different on purpose

- **Where a value comes from** stands before the description of a setting that is not at its default: the user's file, the project, `--config` or this session. omp only colors it. The fixtures are compared without these sentences.
- **A setting that omb does not use yet** is dim and says so, and can be changed all the same, because omp reads the same file. The list is `packages/ca_settings/unused.blood`; `scripts/unused-settings` makes it from the code and fails when the two differ. When the user has made one stricter than the default, the program also says so at the start, once for each value.
- **Settings that omb words or sets otherwise**, such as `tools.textToolCalls`, show omb's own label, description and default. They are listed in `packages/ca_settings/oracle/own_words.json`. The recorded pictures have the settings of 19.8.11: `fixtures/recorded_settings.json` says how those here differ from them, and `as_upstream` in `screen_tests` puts the old ones in their place. A new entry of `own_words.json`, or a setting that a later omp changes, needs a row there.
- **The choices of `tui.resizeScrollback`** say in words of omb's own what is erased, also that the shell's output goes with it.
- **Delete resets** the selected setting to its default. In a terminal omp can only clear texts.
- **A change takes the place of what a flag or a command has set for the session**, as in omp, but only once it is saved: when that failed, or somebody else was faster, the session's value stays. When the project or a `--config` file would then allow the agent more than what was just saved, the session keeps to the saved value by itself, and the screen says so. Resetting a rule for the agent, such as `session.maxCost`, leaves the session's: `--max-cost` still holds. In omp it goes too.
- **After a change that does not count**, because the project or `--config` sets the same, the screen says so. omp shows the old value without a word.
- **A rule that a file asks to loosen** is named (`omb_ca_settings/PARITY.md`, "A file cannot loosen the agent's rules").
- **A change that is not in the file yet** says "This change is not in config.yml yet.", and "Saving…" while it is on its way. After a failure the first stays until a later save has written it. Bringing the file to disk can take seconds when the disk is busy. omp shows the new value at once and nothing else.
- **When somebody else changes the same setting** while a save waits for the file, their value stays, as in omp, and the screen says so. omp only logs it.
- **A value that could not be saved** is reported. omp writes later and in the background, and logs the failure.
- **Secrets**: omp has a field for them on this window. Here the program asks for one in the form of a login, and the screen never holds it. An emptied field does not remove a secret; Delete does.
- **Addresses** with a password, a query or a fragment are shown without them and asked for like a secret; one with an `@` behind the host shows only its scheme. omp shows them whole.
- **`stream.redactPatterns`** shows the number of patterns. omp shows the patterns, which may name what they hide.
- **An older answer** does not undo a newer change of the same setting.
- **Removing a whole chain of fallbacks** takes the same key twice. omp removes it at once, and nothing brings it back.
- **Line breaks and escape sequences** in a value are not drawn.
- **A paste starts a search** as typing does, so Escape without a match goes back to the page where it began. omp goes back to the page of the search before.
- A window with fewer than 12 rows shows one line and the list. omp draws its smallest window, 14 rows, and the terminal cuts it.
- **`/providers`** has the scene's list without the setup around it: no logo, steps or frame. The sentence above the list and the keys below it go when the window is low. The title of an open group and "close" or "go back" stand where omp has the frame and its hint.
- **The roles are a screen of their own.** omp's hub has them beside a list of providers. So the arrow keys do not go to that list, and a letter after a search is a command for the roles; in omp it goes on with the search in the list of all models.
- **While a change of a role is on its way** only Escape does something. omp waits only for the session's model.
- **A chain or cycle that changed on disk** since the screen read it is not written over: the files are read first, and the screen says that they have changed. omp writes its whole list, and what somebody else added is gone.
- **A level for a role** is not written when the role has got another model since the level was asked for. omp puts the old model back.
- **When the project, `--config` or the session decides** over a role, chain or cycle that was just written, the screen says so. omp shows the old value without a word.
- **When settings change while the roles are open**, the chosen row and an open question stay with their role or entry. In omp they stay with its number.
- **A role whose model is gone** shows its text, and `x` clears it. omp shows it as a role without a model, and `x` does nothing.
- **A held `x`** clears one row. In omp it goes on with the next.
- The list of models for a role shows provider, id and price. omp also shows windows, speeds and scores, tabs for the kinds of models, and a line about the chosen one.

## The same as omp, though it surprises

- A search for "dark theme" chooses "Codex Daybreak Blue" first, and Enter switches that setting; "Dark Theme" is the row below. The search finds the words in descriptions too, and shows the page with the best match first. omp 19.8.11 does the same (`fixtures/screens.jsonl`, "search for a theme").

## Missing

- On the page of installed plugins: features and settings of a plugin from a marketplace, and installing one there (`/marketplace` does). A plugin with code is turned on by the question of `/plugins`, for which the screen closes; the same goes for a feature that is turned on. A secret of a plugin is asked for in the form of a login.
- The previews of a composer shape and of a snapcompact shape under their menus, and that of status line settings.
- The mouse. The screen gets only keys (`omb_ca_tui/README.md`, "Screens of other packages").
- The native window of a Tern terminal: omb draws rows there too.
- From omp's model hub (the list of all models is in `omb_ca_tui`): its chart, the choice of roles for a model, presets, the limit for compaction, and what it does for providers.
- The list of providers for `/logout`: omb's `/logout` lists the accounts themselves. The states "checking" and "invalid" of a credential, which only that list and `/login` show.

## Upstream's tests

| File | Tests | Ported | Left out |
|---|---|---|---|
| `modes/components/settings-menu-search` | 3 | 3 | |
| `modes/components/settings-search-selection` | 4 | 4 | |
| `modes/components/settings-selector-memory-refresh` | 6 | 6 | |
| `modes/components/settings-multiselect` | 4 | 3 | one that clicks a section |
| `modes/components/settings-layout` | 4 | 3, in `omb_ca_settings` | the menu of composer shapes, which the program supplies |
| `config/settings-panel-clear` | 3 | 3 | the one about a list of the project, with `contextFiles.extra` here |
| `modes/components/settings-shape-preview` | 1 | 0 | the preview is missing |
| `selector-controller-settings-single` | 9 | 0 | opening windows belongs to `omb_ca_tui` |
| `modes/components/oauth-selector` | 8 | 5, in the recorded cases | three about `/logout` |
| `model-hub`, the parts "role chips and roles view", "quick-switch cycle", "assignment strips" and "fallback chains" | 38 | 23, most in the recorded cases | nine about choosing roles for a model in the list of all models, two about presets, one about the warmed list, one about the symbols of a theme, one that clicks, and one about `--models`, which `omb_ca_models` tests |

Most are covered by the recorded sequences, where upstream's own window gives the answers.
