import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceModels, OPEN_MODEL_CREDITS, safeFileName, systemPrompt, triangleModel } from "../models.js";

test("stand-ins only when no Triangle GGUF is configured", () => {
  const list = deviceModels({});
  assert.ok(list.length >= 2);
  assert.ok(list.every((m) => m.id !== "triangle-llm"));
  for (const m of list) {
    assert.doesNotMatch(m.name + m.note, /Qwen|Alibaba/);
    assert.match(systemPrompt(m), /not Triangle LLM, and TriangleOS did not build you/);
  }
});

test("Triangle LLM is first when configured, and credits Qwen3", () => {
  const list = deviceModels({ ggufRepo: "TriangleOS/triangle-llm-v1-gguf", ggufFile: "triangle-llm-v1-Q4_K_M.gguf", ggufMb: "2500" });
  assert.equal(list[0].id, "triangle-llm");
  assert.equal(list[0].approxMb, 2500);
  assert.match(list[0].url, /^https:\/\/huggingface\.co\/TriangleOS\/triangle-llm-v1-gguf\/resolve\/main\//);
  assert.match(systemPrompt(list[0]), /fine-tuned from Qwen3/);
  assert.match(OPEN_MODEL_CREDITS, /Apache-2\.0/);
});

test("unsafe repo or file names are ignored", () => {
  assert.equal(triangleModel({ ggufRepo: "a/../b", ggufFile: "x.gguf" }), null);
  assert.equal(triangleModel({ ggufRepo: "TriangleOS/x", ggufFile: "../x.gguf" }), null);
  assert.equal(triangleModel({ ggufRepo: "TriangleOS/x", ggufFile: "x.bin" }), null);
  assert.throws(() => safeFileName("../evil.gguf"));
  assert.throws(() => safeFileName("a/b.gguf"));
  assert.equal(safeFileName("Qwen3-4B-Q4_K_M.gguf"), "Qwen3-4B-Q4_K_M.gguf");
});
