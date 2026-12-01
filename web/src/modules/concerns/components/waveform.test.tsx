// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { audioLevels, ConcernWaveform, voiceEnvelope } from "./waveform";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("averages a long take into fewer bars and stretches a short one across them", () => {
  expect(voiceEnvelope([0.8, 0, 0.1, 0.3, 0, 1], 3)).toEqual([0.4, 0.2, 0.5]);
  expect(voiceEnvelope([0.8, 0, 0.1], 6)).toEqual([0.8, 0.8, 0, 0, 0.1, 0.1]);
  expect(voiceEnvelope([], 12)).toEqual([]);
});

it("prints successive audio intervals and preserves their shape through pause, resume and stop", () => {
  const fillRect = vi.fn();
  const pen = { setTransform: vi.fn(), clearRect: vi.fn(), fillRect, fillStyle: "", globalAlpha: 1 };
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  let frame: FrameRequestCallback = () => {};
  vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => { frame = callback; return 1; }));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  let sample = 255;
  const disconnect = vi.fn();
  const close = vi.fn(async () => {});
  vi.stubGlobal("AudioContext", class {
    createAnalyser() { return { fftSize: 2048, getByteTimeDomainData: (samples: Uint8Array) => samples.fill(sample) }; }
    createMediaStreamSource() { return { connect: vi.fn(), disconnect }; }
    resume = async () => {};
    close = close;
  });
  const stream = {} as MediaStream;
  const view = render(<ConcernWaveform stream={stream} paused={false} />);
  act(() => frame(100));
  const firstHeight = fillRect.mock.calls.at(-1)![3];
  expect(firstHeight).toBeGreaterThan(2);
  sample = 128;
  fillRect.mockClear();
  act(() => frame(200));
  expect(fillRect.mock.calls.map(call => call[3])).toEqual([firstHeight, 2]);
  fillRect.mockClear();
  view.rerender(<ConcernWaveform stream={stream} paused />);
  expect(fillRect.mock.calls.map(call => call[3])).toEqual([firstHeight, 2]);
  expect(disconnect).toHaveBeenCalled();
  expect(close).toHaveBeenCalled();
  view.rerender(<ConcernWaveform stream={stream} paused={false} />);
  fillRect.mockClear();
  act(() => frame(300));
  expect(fillRect.mock.calls.map(call => call[3])).toEqual([firstHeight, 2, 2]);
  fillRect.mockClear();
  view.rerender(<ConcernWaveform stream={null} paused progress={0.5} />);
  expect(fillRect.mock.calls.map(call => call[3])).toEqual([firstHeight, 2, 2]);
  fillRect.mockClear();
  view.rerender(<ConcernWaveform stream={null} paused fit progress={0.5} />);
  expect(fillRect.mock.calls).toHaveLength(25);
});

it("measures each 80 ms window of decoded audio", () => {
  expect(audioLevels(new Float32Array([0.5, -0.5, 0, 0, 1]), 25)).toEqual([0.5, 0, 1]);
});
