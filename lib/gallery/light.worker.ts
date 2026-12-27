import { lighting, type lightSamples, type Light, type LightRequest } from "./light";

function bitmap(canvas: HTMLCanvasElement | OffscreenCanvas) {
  if (!(canvas instanceof OffscreenCanvas)) throw new Error("Offscreen canvas unavailable");
  return canvas.transferToImageBitmap();
}

self.onmessage = ({ data }: MessageEvent<{ request: LightRequest; samples: ReturnType<typeof lightSamples> }>) => {
  const light = lighting(data.request, data.samples);
  const sheet = bitmap(light.sheet);
  const bands = light.bands && bitmap(light.bands);
  const result: Light<ImageBitmap> = { ...light, sheet, bands };
  self.postMessage(result, { transfer: bands ? [sheet, bands] : [sheet] });
};
