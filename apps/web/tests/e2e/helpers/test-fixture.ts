import {
  test as base,
  expect,
  type APIResponse,
  type Request,
  type Response,
  type Route,
} from '@playwright/test';
import { assertResponse, findEndpoint } from '@tobu/contracts/endpoints';
import { installMockGuard } from './mock-guard';
export type { Page } from '@playwright/test';

const capturedBodies = new WeakMap<Request, string>();
const proxyBodies = new WeakMap<Request, Promise<string>>();

type MockJsonResponse = {
  status?: number;
  headers?: Record<string, string>;
  contentType?: string;
  body?: string;
  json?: unknown;
};

/** Use the exact fulfilled JSON for contract checks even after Chrome discards it. */
export async function fulfillMockJson(
  route: Route,
  { json, body, contentType, ...options }: MockJsonResponse,
): Promise<void> {
  const text = json === undefined ? body : JSON.stringify(json);
  capturedBodies.set(route.request(), text ?? '');
  await route.fulfill({
    ...options,
    body: text,
    contentType:
      contentType || (json === undefined ? undefined : 'application/json'),
  });
}

/** Record a test override, whose body differs from the real proxy response. */
export async function fulfillCapturedApiResponse(
  route: Route,
  response: APIResponse,
  body: string,
): Promise<void> {
  capturedBodies.set(route.request(), body);
  await route.fulfill({ response, body });
}

async function readProxyBody(response: Response): Promise<string> {
  const path = new URL(response.url()).pathname;
  const lookup = process.env['TOBU_BROWSER_RESPONSE_LOOKUP'];
  const id = response.headers()['x-tobu-test-response-id'];
  if (!lookup || !id || !/^[a-f0-9-]{36}$/.test(id))
    throw new Error(`Missing captured response for ${path}`);
  const captured = await fetch(new URL(id, lookup), {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!captured.ok)
    throw new Error(`Captured response unavailable for ${path}`);
  return captured.text();
}

export async function capturedApiText(response: Response): Promise<string> {
  const request = response.request();
  const override = capturedBodies.get(request);
  if (override !== undefined) return override;
  let reading = proxyBodies.get(request);
  if (!reading) {
    reading = readProxyBody(response);
    proxyBodies.set(request, reading);
  }
  return reading;
}

export async function capturedApiJson(response: Response): Promise<unknown> {
  return JSON.parse(await capturedApiText(response));
}

export async function assertCapturedApiResponse(
  response: Response,
): Promise<void> {
  const request = response.request();
  const text = await capturedApiText(response);
  assertResponse(
    request.method(),
    new URL(response.url()).pathname,
    response.status(),
    response.status() === 204 && text === '' ? undefined : JSON.parse(text),
  );
}

export type TestOptions = {
  /**
   * When `true` (default), all API calls are intercepted with mock responses.
   *
   * When `false`, the isolated test proxy captures real API responses.
   *
   * From the repository root, use npm run e2e for mocks and
   * npm run e2e:real for the isolated real API stack.
   */
  useMocks: boolean;
};

export const test = base.extend<TestOptions>({
  useMocks: [true, { option: true }],
  page: async ({ page, useMocks }, use) => {
    const pending: Promise<void>[] = [];
    const errors: string[] = [];
    // Registered first: specific mocks added by tests take precedence.
    // Fail closed instead of forwarding forgotten mocks to Vite/the real API.
    if (useMocks) {
      await installMockGuard(page, (message) => errors.push(message));
    } else if (!process.env['TOBU_BROWSER_RESPONSE_LOOKUP']) {
      throw new Error(
        'Run real API browser tests through scripts/test-stack.mjs',
      );
    }
    const validate = async (request: Request, response: Response | null) => {
      const path = new URL(request.url()).pathname;
      const endpoint = findEndpoint(request.method(), path);
      if (!response?.ok() || !endpoint) return;
      try {
        if (useMocks && !capturedBodies.has(request))
          throw new Error(
            'Mock response must be recorded with fulfillMockJson',
          );
        await assertCapturedApiResponse(response);
        if (endpoint.body) endpoint.body.parse(request.postDataJSON());
      } catch (error) {
        errors.push(`${request.method()} ${path}: ${String(error)}`);
      }
    };
    const onResponse = (response: Response) => {
      pending.push(validate(response.request(), response));
    };
    const onFinished = (request: Request) => {
      const path = new URL(request.url()).pathname;
      if (findEndpoint(request.method(), path))
        pending.push(
          request.response().then((response) => validate(request, response)),
        );
    };
    if (useMocks) page.on('response', onResponse);
    else page.on('requestfinished', onFinished);
    try {
      await use(page);
    } finally {
      if (useMocks) page.off('response', onResponse);
      else page.off('requestfinished', onFinished);
      await Promise.all(pending);
    }
    expect(errors, 'HTTP contract violations (including test mocks)').toEqual(
      [],
    );
  },
});

export { expect };
