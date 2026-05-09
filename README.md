# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## Local Model Loading (Transformers.js Custom usage)

This project is configured to load the model from local files only:

- Model root: `/models/`
- Model id: `openai/privacy-filter`
- Effective folder: `/models/openai/privacy-filter`
- Remote model loading is disabled (`env.allowRemoteModels = false`)

In this Vite app, place model files under:

- `public/models/openai/privacy-filter/`

You should copy the full Transformers.js model snapshot files for `openai/privacy-filter` into that folder (for example: `config.json`, tokenizer files, and ONNX model files).

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

## 最小本地可用模型目录
public/
models/
openai/
privacy-filter/
config.json
tokenizer.json
tokenizer_config.json
viterbi_calibration.json
onnx/
model_q4.onnx
model_q4.onnx_data