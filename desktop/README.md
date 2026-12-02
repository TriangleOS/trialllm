# Triangle LLM desktop app

Electron app for Windows, macOS (Apple silicon) and Linux. It downloads a GGUF model once into the app's
own data folder and answers with llama.cpp through [node-llama-cpp](https://github.com/withcatai/node-llama-cpp)
(MIT), using the graphics card when there is one (Metal, Vulkan) and the processor otherwise. No account,
no server and no AI keys: after the download it works offline.

## Models

Until Triangle LLM v1's GGUF is published, the app offers Qwen3 1.7B and 4B (Alibaba, Apache-2.0, 4-bit by
Unsloth), labelled as stand-ins. To add Triangle LLM, set the repository variables used by the phone app
(`TRIANGLE_GGUF_REPO`, `TRIANGLE_GGUF_FILE`, optional `TRIANGLE_GGUF_MB`) and re-run the `desktop` workflow.
The Hugging Face repo must be public for the app to download from it.

## Builds (free)

`.github/workflows/desktop.yml` builds on GitHub's free runners (public repo). Pull requests get installers as
artifacts. Each push to main publishes the `desktop-latest` pre-release:

- Windows: `triangle-llm-desktop-win-x64.exe`
- macOS: `triangle-llm-desktop-mac-arm64.dmg`
- Linux: `triangle-llm-desktop-linux-x86_64.AppImage`

They are not code-signed (that needs paid certificates), so Windows SmartScreen and macOS Gatekeeper warn the
first time.

## Run locally

```bash
cd desktop
npm ci
npm test
npm start      # writes config.json from the env vars above, then opens the app
npm run dist   # installer for this computer's platform in dist/
```
