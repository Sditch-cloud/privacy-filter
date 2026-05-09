import { env, pipeline } from "@huggingface/transformers";

type DetectorEntity = {
  start?: number;
  end?: number;
  score?: number;
  word?: string;
  entity?: string;
  entity_group?: string;
};

type DetectorPipeline = (
  text: string,
  options?: Record<string, unknown>,
) => Promise<DetectorEntity[] | DetectorEntity>;

type MainToWorkerMessage =
  | { type: "load-model" }
  | { type: "filter-text"; text: string; requestId: number };

type WorkerToMainMessage =
  | { type: "status"; message: string }
  | { type: "model-ready" }
  | { type: "filter-result"; requestId: number; sourceText: string; entities: DetectorEntity[] }
  | { type: "error"; scope: "load-model" | "filter-text"; message: string; requestId?: number };

let detectorPromise: Promise<DetectorPipeline> | null = null;
const LOCAL_MODEL_ID = "openai/privacy-filter";
const LOCAL_MODEL_ROOT = "/models/";

// Transformers.js Custom usage: load models from a local directory only.
env.localModelPath = LOCAL_MODEL_ROOT;
env.allowRemoteModels = false;
env.allowLocalModels = true;

async function getDetector(): Promise<DetectorPipeline> {
  if (!("gpu" in navigator)) {
    throw new Error("WebGPU is unavailable in Worker scope.");
  }

  if (!detectorPromise) {
    detectorPromise = (async () => {
      const model = await pipeline("token-classification", LOCAL_MODEL_ID, {
        device: "webgpu",
        dtype: "q4",
      });

      return model as unknown as DetectorPipeline;
    })();
  }

  return detectorPromise;
}

function postToMain(payload: WorkerToMainMessage): void {
  self.postMessage(payload);
}

self.onmessage = async (event: MessageEvent<MainToWorkerMessage>) => {
  const message = event.data;

  if (message.type === "load-model") {
    postToMain({
      type: "status",
      message: "正在从 /models/openai/privacy-filter 加载本地模型 (q4)...",
    });

    try {
      await getDetector();
      postToMain({ type: "model-ready" });
    } catch (error) {
      postToMain({
        type: "error",
        scope: "load-model",
        message: error instanceof Error ? error.message : String(error),
      });
    }

    return;
  }

  if (message.type === "filter-text") {
    postToMain({ type: "status", message: "正在识别敏感信息..." });

    try {
      const detector = await getDetector();
      const result = await detector(message.text, { aggregation_strategy: "simple" });
      const entities = Array.isArray(result) ? result : [result];

      postToMain({
        type: "filter-result",
        requestId: message.requestId,
        sourceText: message.text,
        entities,
      });
    } catch (error) {
      postToMain({
        type: "error",
        scope: "filter-text",
        requestId: message.requestId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
};
