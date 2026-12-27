import { lightSamples, type Light, type LightRequest } from "./light";

export function lightClient() {
  let worker: Worker | undefined;
  let finish: ((light?: Light<ImageBitmap>) => void) | undefined;

  function dispose() {
    worker?.terminate();
    worker = undefined;
    finish?.();
  }

  if (typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined") {
    try {
      worker = new Worker(new URL("./light.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<Light<ImageBitmap>>) => finish?.(event.data);
      worker.onmessageerror = dispose;
      worker.onerror = event => {
        event.preventDefault();
        dispose();
      };
    } catch {
      dispose();
    }
  }

  // Send only the five sample grids. Copying a full decoded photograph
  // into an ImageBitmap can block input for several frames.
  let pending = Promise.resolve();
  function prepare(request: LightRequest, image: HTMLImageElement, current: () => boolean) {
    if (!worker) return;
    const job = pending.then(async () => {
      if (!worker || !current()) return;
      try {
        const samples = lightSamples(image);
        const painter = worker;
        return await new Promise<Light<ImageBitmap> | undefined>(resolve => {
          const timeout = setTimeout(dispose, 2000);
          finish = light => {
            clearTimeout(timeout);
            finish = undefined;
            resolve(light);
          };
          painter.postMessage({ request, samples }, samples.map(s => s.data.buffer));
        });
      } catch {
        dispose();
      }
    });
    pending = job.then(() => {});
    return job;
  }
  return { prepare, dispose };
}
