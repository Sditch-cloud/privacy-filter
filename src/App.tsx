import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

type DetectorEntity = {
  start?: number;
  end?: number;
  score?: number;
  word?: string;
  entity?: string;
  entity_group?: string;
};

type WorkerToMainMessage =
  | { type: "status"; message: string }
  | { type: "model-ready" }
  | { type: "filter-result"; requestId: number; sourceText: string; entities: DetectorEntity[] }
  | { type: "error"; scope: "load-model" | "filter-text"; message: string; requestId?: number };

type MainToWorkerMessage =
  | { type: "load-model" }
  | { type: "filter-text"; text: string; requestId: number };

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function redactWithSpans(text: string, entities: DetectorEntity[]): string {
  const ranges = entities
    .filter((item) => Number.isFinite(item.start) && Number.isFinite(item.end))
    .map((item) => ({
      start: Math.max(0, item.start as number),
      end: Math.max(0, item.end as number),
      label: item.entity_group ?? item.entity ?? "SENSITIVE",
    }))
    .filter((item) => item.end > item.start)
    .sort((a, b) => a.start - b.start);

  if (ranges.length === 0) {
    return text;
  }

  let output = "";
  let cursor = 0;

  for (const range of ranges) {
    if (range.start < cursor) {
      continue;
    }

    output += text.slice(cursor, range.start);
    output += `[REDACTED:${range.label}]`;
    cursor = range.end;
  }

  output += text.slice(cursor);
  return output;
}

function redactWithWords(text: string, entities: DetectorEntity[]): string {
  let output = text;

  for (const entity of entities) {
    const word = entity.word?.trim();
    if (!word) {
      continue;
    }

    const matcher = new RegExp(escapeRegExp(word), "g");
    const label = entity.entity_group ?? entity.entity ?? "SENSITIVE";
    output = output.replace(matcher, `[REDACTED:${label}]`);
  }

  return output;
}

function App() {
  const [inputText, setInputText] = useState(
    "Alice Zhang lives at 123 Main Street. Reach her at alice@example.com or +1-202-555-0136.",
  );
  const [outputText, setOutputText] = useState("");
  const [detected, setDetected] = useState<DetectorEntity[]>([]);
  const [statusText, setStatusText] = useState("模型未加载");
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [errorText, setErrorText] = useState("");
  const workerRef = useRef<Worker | null>(null);
  const activeRequestIdRef = useRef<number | null>(null);
  const requestCounterRef = useRef(0);

  const webgpuSupported = useMemo(
    () => typeof navigator !== "undefined" && "gpu" in navigator,
    [],
  );

  useEffect(() => {
    const worker = new Worker(new URL("./privacyWorker.ts", import.meta.url), { type: "module" });

    worker.onmessage = (event: MessageEvent<WorkerToMainMessage>) => {
      const message = event.data;

      if (message.type === "status") {
        setStatusText(message.message);
        return;
      }

      if (message.type === "model-ready") {
        setIsLoadingModel(false);
        setStatusText("模型就绪：openai/privacy-filter (q4) @ webgpu");
        return;
      }

      if (message.type === "filter-result") {
        if (activeRequestIdRef.current !== message.requestId) {
          return;
        }

        const entities = message.entities;
        setDetected(entities);

        const spanRedacted = redactWithSpans(message.sourceText, entities);
        const redacted =
          spanRedacted === message.sourceText
            ? redactWithWords(message.sourceText, entities)
            : spanRedacted;
        setOutputText(redacted);
        setStatusText(`完成，检测到 ${entities.length} 个敏感片段`);
        setIsFiltering(false);
        activeRequestIdRef.current = null;
        return;
      }

      if (message.type === "error") {
        if (message.scope === "filter-text") {
          if (
            typeof message.requestId === "number" &&
            activeRequestIdRef.current !== null &&
            message.requestId !== activeRequestIdRef.current
          ) {
            return;
          }

          setIsFiltering(false);
          activeRequestIdRef.current = null;
        }

        if (message.scope === "load-model") {
          setIsLoadingModel(false);
          setStatusText("模型加载失败");
        } else {
          setStatusText("推理失败");
        }

        setErrorText(message.message);
      }
    };

    worker.onerror = (event) => {
      setIsLoadingModel(false);
      setIsFiltering(false);
      activeRequestIdRef.current = null;
      setStatusText("Worker 发生错误");
      setErrorText(event.message || "Worker failed unexpectedly");
    };

    workerRef.current = worker;

    return () => {
      workerRef.current = null;
      worker.terminate();
    };
  }, []);

  async function loadModel() {
    if (!webgpuSupported) {
      setErrorText("当前环境不支持 WebGPU，无法按要求使用 device: 'webgpu' 推理。");
      setStatusText("WebGPU 不可用");
      return;
    }

    setErrorText("");
    setIsLoadingModel(true);
    setStatusText("正在加载 openai/privacy-filter (q4)...");

    const worker = workerRef.current;
    if (!worker) {
      setIsLoadingModel(false);
      setStatusText("Worker 未就绪");
      setErrorText("Unable to start worker.");
      return;
    }

    const payload: MainToWorkerMessage = { type: "load-model" };
    worker.postMessage(payload);
  }

  async function runFilter() {
    if (!inputText.trim()) {
      setOutputText("");
      setDetected([]);
      setIsFiltering(false);
      return;
    }

    if (!webgpuSupported) {
      setErrorText("当前环境不支持 WebGPU，无法按要求使用 device: 'webgpu' 推理。");
      return;
    }

    setErrorText("");
    setIsFiltering(true);

    const worker = workerRef.current;
    if (!worker) {
      setStatusText("Worker 未就绪");
      setErrorText("Unable to start worker.");
      setIsFiltering(false);
      return;
    }

    requestCounterRef.current += 1;
    const requestId = requestCounterRef.current;
    activeRequestIdRef.current = requestId;

    const payload: MainToWorkerMessage = {
      type: "filter-text",
      text: inputText,
      requestId,
    };

    worker.postMessage(payload);
  }

  return (
    <main className="page">
      <section className="panel">
        <p className="badge">Local Privacy Filter</p>
        <h1>本地敏感信息过滤</h1>
        <p className="subtitle">
          模型：<strong>openai/privacy-filter</strong>，量化：<strong>q4</strong>，设备：
          <strong>webgpu</strong>，目录：<strong>/models/openai/privacy-filter</strong>
        </p>

        <div className="actions">
          <button onClick={loadModel} disabled={isLoadingModel || isFiltering || !webgpuSupported}>
            {isLoadingModel ? "加载中..." : "加载本地模型"}
          </button>
          <button onClick={runFilter} disabled={isFiltering || isLoadingModel || !webgpuSupported}>
            {isFiltering ? "过滤中..." : "过滤敏感信息"}
          </button>
        </div>

        <p className="status">状态：{statusText}</p>
        {!webgpuSupported && (
          <p className="error">未检测到 WebGPU（navigator.gpu）。请在支持 WebGPU 的环境中运行。</p>
        )}
        {errorText && <p className="error">错误：{errorText}</p>}

        <label htmlFor="source" className="label">
          原始文本
        </label>
        <textarea
          id="source"
          value={inputText}
          onChange={(event) => setInputText(event.currentTarget.value)}
          placeholder="输入需要检测与脱敏的文本..."
        />

        <label htmlFor="result" className="label">
          脱敏结果
        </label>
        <textarea id="result" readOnly value={outputText} placeholder="过滤结果会显示在这里" />

        <div className="result-meta">
          <h2>识别详情</h2>
          <ul>
            {detected.map((item, index) => (
              <li key={`${item.word ?? "entity"}-${index}`}>
                <span>{item.word ?? "(span)"}</span>
                <span>{item.entity_group ?? item.entity ?? "SENSITIVE"}</span>
                <span>{typeof item.score === "number" ? item.score.toFixed(3) : "n/a"}</span>
              </li>
            ))}
          </ul>
          {detected.length === 0 && <p className="empty">暂无识别结果</p>}
        </div>
      </section>
    </main>
  );
}

export default App;
