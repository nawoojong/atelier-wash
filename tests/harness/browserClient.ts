import { spawn, ChildProcess } from 'child_process';
import { chromium, Browser, Page } from 'playwright';
import type {
  HarnessDecodeResponse,
  HarnessRenderRequest,
  HarnessRenderResponse,
} from '../../src/qaHarnessEntry';
import { fileToDataUrl } from './pngIo';

export interface DecodedBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface RenderedBufferPair {
  width: number;
  height: number;
  adjusted: Uint8ClampedArray;
  rendered: Uint8ClampedArray;
}

function base64ToUint8Clamped(b64: string): Uint8ClampedArray {
  const buf = Buffer.from(b64, 'base64');
  return new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength);
}

async function waitForServer(url: string, timeoutMs = 25000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for Vite harness server at ${url}`);
}

export class WatercolorBrowserClient {
  private serverProc: ChildProcess | null = null;
  private browser: Browser | null = null;
  private page: Page | null = null;
  private harnessUrl: string;

  constructor(port = 4173) {
    this.harnessUrl =
      process.env.WATERCOLOR_HARNESS_URL ||
      `http://127.0.0.1:${port}/test-harness.html`;
  }

  public async start(): Promise<void> {
    if (!process.env.WATERCOLOR_HARNESS_URL) {
      const port = new URL(this.harnessUrl).port || '4173';
      this.serverProc = spawn(
        'npx',
        ['vite', '--port', port, '--host', '127.0.0.1', '--strictPort'],
        {
          stdio: 'pipe',
          env: { ...process.env, DISABLE_HMR: 'true' },
        }
      );
      await waitForServer(this.harnessUrl);
    }

    this.browser = await chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });

    this.page = await this.browser.newPage();
    await this.page.goto(this.harnessUrl, { waitUntil: 'networkidle' });
    await this.page.waitForFunction(() => Boolean((window as unknown as { __WATERCOLOR_HARNESS__?: { ready?: boolean } }).__WATERCOLOR_HARNESS__?.ready));
  }

  public async decodeFile(filePath: string, targetLongSide = 1024): Promise<DecodedBuffer> {
    if (!this.page) throw new Error('Browser client not started');
    const dataUrl = fileToDataUrl(filePath);
    const res = await this.page.evaluate(
      async ({ url, dim }) => {
        const harness = (window as unknown as {
          __WATERCOLOR_HARNESS__: {
            decodeImage: (u: string, d?: number) => Promise<HarnessDecodeResponse>;
          };
        }).__WATERCOLOR_HARNESS__;
        return harness.decodeImage(url, dim);
      },
      { url: dataUrl, dim: targetLongSide }
    );
    return {
      width: res.width,
      height: res.height,
      data: base64ToUint8Clamped(res.rgbaBase64),
    };
  }

  public async renderFile(
    filePath: string,
    opts: Omit<HarnessRenderRequest, 'imageDataUrl'>
  ): Promise<RenderedBufferPair> {
    if (!this.page) throw new Error('Browser client not started');
    const dataUrl = fileToDataUrl(filePath);
    const req: HarnessRenderRequest = {
      ...opts,
      imageDataUrl: dataUrl,
    };
    const res = await this.page.evaluate(async (payload) => {
      const harness = (window as unknown as {
        __WATERCOLOR_HARNESS__: {
          render: (r: HarnessRenderRequest) => Promise<HarnessRenderResponse>;
        };
      }).__WATERCOLOR_HARNESS__;
      return harness.render(payload);
    }, req);

    return {
      width: res.width,
      height: res.height,
      adjusted: base64ToUint8Clamped(res.adjustedBase64),
      rendered: base64ToUint8Clamped(res.renderedBase64),
    };
  }

  public async close(): Promise<void> {
    await this.page?.close().catch(() => {});
    await this.browser?.close().catch(() => {});
    if (this.serverProc && !this.serverProc.killed) {
      this.serverProc.kill('SIGTERM');
    }
    this.page = null;
    this.browser = null;
    this.serverProc = null;
  }
}
