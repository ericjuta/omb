# Whose vocabularies these are

`oracle/pack.py` makes the files in `data/` from those in upstream's `crates/natives/data`, at the commit that `PORTING.md` names. It changes how they are stored, not what they say: it reads each file back and compares. Several are stored as changes to another one, so a file also holds a part of its base.

Upstream names no licence for some of them. So the licences below are from the publishers' own pages, read on 2026-12-23, and every vocabulary was compared with the publisher's file of the revision given here. All tokens and their numbers are the same, with one exception below.

| File | Publisher's file | Revision | Licence |
|---|---|---|---|
| `o200k` | https://openaipublic.blob.core.windows.net/encodings/o200k_base.tiktoken | SHA-256 446a9538cb6c348e3516120d7c08b09f57c36495e2acfffe59a5bf8b0cfb1a2d | MIT, copyright 2022 OpenAI, Shantanu Jain: `LICENSE-tiktoken` |
| `cl100k` | https://openaipublic.blob.core.windows.net/encodings/cl100k_base.tiktoken | SHA-256 223921b76ee99bde995b7ff738513eef100fb51d18c93597a113bcffe865b2a7 | the same |
| `qwen2` | `tokenizer.json` of https://huggingface.co/Qwen/Qwen2.5-7B-Instruct | a09a35458c702b33eeacc393d103063234e8bc28 | Apache 2.0, copyright 2024 Alibaba Cloud |
| `qwen3` | `tokenizer.json` of https://huggingface.co/Qwen/Qwen3.8-27B | 37561816e66b5b9153b1b64c10968c18c1e6f4a0 | Apache 2.0, copyright 2026 Alibaba Cloud |
| `deepseek3` | `tokenizer.json` of https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash | 60d8d70770c6776ff598c94bb586a859a38244f1 | MIT, copyright 2023 DeepSeek: `LICENSE-DeepSeek` |
| `kimi_k2` | `tiktoken.model` of https://huggingface.co/moonshotai/Kimi-K2-Instruct | fd1984e2b7a3350dbf7305fe73a4ede25c14de50 | Modified MIT, copyright 2025 Moonshot AI: `LICENSE-Kimi-K2` |
| `glm5` | `tokenizer.json` of https://huggingface.co/zai-org/GLM-5 | c183ef8c61faee82855eca1ed9bb3a9a7ce3b0b2 | MIT, as the model's page says. The project's repository, https://github.com/zai-org/GLM-5 at 8cc6fd8abe051a326821e5fcd16094b52d7e05f4, has Apache 2.0, copyright 2026 Z.AI Co., Ltd |
| `minimax` | `tokenizer.json` of https://huggingface.co/MiniMaxAI/MiniMax-M1-80k | 8d1494b1a260e22040d5b9b2eb332eb44500b34d | Apache 2.0, copyright 2025 MiniMax |
| `llama4` | `tokenizer.json` of https://huggingface.co/meta-models/Muse-Glimmer-30B | 1b461a261934254dc8f8a1cdce71687c72498b50 | Apache 2.0, copyright Meta Platforms, Inc. |
| `gemma4` | `tokenizer.json` of https://huggingface.co/google/gemma-4-E4B-it | 4ecc2ba63bcac23ba4a767fc87025b1450f84c9c | Apache 2.0, copyright Google LLC. Google's licence page: https://ai.google.dev/gemma/docs/gemma_4_license |
| `ctok_v3`, `ctok_v4_7` | https://github.com/sanderland/ctok, 1.0.0 | df3b59b5e645289a5eadc8e24036b99d39c333c4 | MIT, copyright 2026 Sander Land: `LICENSE-ctok` |
| `jev_base`, `jev_whole` | tokens of `o200k_base` that the authors of oh-my-pi chose, from token counts that they measured | upstream's commit | MIT, as `o200k` and as upstream |

`LICENSE-APACHE` is the Apache License 2.0. These files are modified in the sense of its section 4: they are stored in another format, without what only the publisher's own software needs.

Notes:

- OpenAI's vocabularies are not in the repository of tiktoken. Its code, https://github.com/openai/tiktoken at 79dc2c0533685b893616c78160b5d9e40876e724, names the two addresses and hashes above. The files themselves carry no licence text; we take the MIT licence of tiktoken to cover them.
- `kimi_k2` is byte for byte the same in Kimi K2 and Kimi K3. We use it under the licence of K2. That one has a condition that MIT has not: who uses it in a commercial product or service with more than 100 million monthly active users or 20 million US dollars of monthly revenue has to display "Kimi K2" there. It also holds for those who pass omb on.
- `deepseek3` is the same in DeepSeek V3 and V4. DeepSeek V3's model has a licence of its own with limits on use; V4 has MIT.
- `qwen3` leaves out 201 tokens that are in the publisher's file, as upstream does.

`fixtures/gemini4-language-tax.json` has texts and counts by Jonhisking / TokenSave (2026), CC BY 4.0. The file says where they come from.

`fixtures/gemma3.json` is upstream's fixture with counts and hashes in place of the token numbers.

## What is not here

The vocabularies of Gemma 3 (`gemma3_cleaned_262144_v2.spiece.model` of google/gemma_pytorch, commit 014acb7ac4563a5f77c76d7ff98f31b568c16508) and of Gemini 4, which oh-my-pi derived from it, are under the Gemma Terms of Use, https://gemma.ai/resources/terms. These bind everybody who gets the data. So omb does not contain them, and estimates these counts with `gemma4`. `README.md` says how to use the files if you have them; whoever does that has to follow the terms.
