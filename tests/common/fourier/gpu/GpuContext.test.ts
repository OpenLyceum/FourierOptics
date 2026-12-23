import { afterEach, expect, it, vi } from "vitest";
import {
  demoteGpuContext,
  gpuContextProperty,
  initializeGpuContext,
} from "../../../../src/common/fourier/gpu/GpuContext.js";

afterEach(() => {
  gpuContextProperty.value = null;
  vi.unstubAllGlobals();
});

function fakeDevice() {
  let lose: () => void = () => undefined;
  const lost = new Promise<void>((resolve) => {
    lose = resolve;
  });
  return {
    lost,
    lose,
    limits: { maxStorageBufferBindingSize: 2 ** 27, maxBufferSize: 2 ** 28 },
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: () => ({ getCompilationInfo: async () => ({ messages: [] }) }),
    createComputePipelineAsync: async () => ({}),
    addEventListener: () => undefined,
    destroy: () => lose(),
  };
}

function stubGpu(fallback = false) {
  const requestDevice = vi.fn(async () => fakeDevice());
  vi.stubGlobal("GPUShaderStage", { COMPUTE: 4 });
  vi.stubGlobal("navigator", {
    gpu: { requestAdapter: async () => ({ info: { isFallbackAdapter: fallback }, requestDevice }) },
  });
  return requestDevice;
}

it("acquires a new device after the previous one is dropped or lost", async () => {
  const requestDevice = stubGpu();
  await Promise.all([initializeGpuContext("auto"), initializeGpuContext("gpu")]);
  const first = gpuContextProperty.value;
  expect(first).not.toBeNull();
  expect(requestDevice).toHaveBeenCalledTimes(1);
  if (first) {
    demoteGpuContext(first);
  }
  expect(gpuContextProperty.value).toBeNull();

  await initializeGpuContext("gpu");
  const second = gpuContextProperty.value;
  expect(second).not.toBeNull();
  expect(second).not.toBe(first);
  second?.device.destroy();
  await vi.waitFor(() => expect(gpuContextProperty.value).toBeNull());

  await initializeGpuContext("auto");
  expect(gpuContextProperty.value).not.toBeNull();
  expect(requestDevice).toHaveBeenCalledTimes(3);
});

it("opens a fallback adapter only for an explicit GPU choice", async () => {
  const requestDevice = stubGpu(true);
  await Promise.all([initializeGpuContext("auto"), initializeGpuContext("gpu")]);
  expect(requestDevice).toHaveBeenCalledTimes(1);
  expect(gpuContextProperty.value?.fallback).toBe(true);
});
