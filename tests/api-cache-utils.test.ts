import { describe, expect, test } from 'bun:test';

import type { H3Event } from 'h3';

import { definePrivateApiCoalescedEventHandler } from '../server/utils/api-cache-utils';
import { patchGlobals } from './helpers/globals';

interface MockEventOptions {
  method?: string;
  url?: string;
}

function createMockEvent(options: MockEventOptions = {}): H3Event {
  const url = options.url ?? '/api/example';
  const method = options.method ?? 'GET';

  return {
    method,
    path: url,
    node: {
      req: {
        originalUrl: url,
        url,
        headers: {},
      },
      res: {
        setHeader: () => undefined,
      },
    },
  } as unknown as H3Event;
}

describe('definePrivateApiCoalescedEventHandler', () => {
  test('coalesces concurrent identical private GET requests', async () => {
    let resolveRequest!: (value: string) => void;
    const pendingRequest = new Promise<string>((resolve) => {
      resolveRequest = resolve;
    });
    let calls = 0;
    const handler = definePrivateApiCoalescedEventHandler(
      () => {
        calls += 1;
        return pendingRequest;
      },
      { pendingMaxAgeMs: 1000 }
    );

    const first = handler(createMockEvent());
    const second = handler(createMockEvent());

    expect(calls).toBe(1);

    resolveRequest('ok');
    expect(await first).toBe('ok');
    expect(await second).toBe('ok');
  });

  test('clears settled GET responses before later identical requests', async () => {
    let calls = 0;
    const handler = definePrivateApiCoalescedEventHandler(() => {
      calls += 1;
      return calls;
    });

    expect(await handler(createMockEvent())).toBe(1);
    expect(await handler(createMockEvent())).toBe(2);
  });

  test('expires hung pending GET responses from the coalescing map', () => {
    let nextId = 1;
    const timers = new Map<number, () => void>();
    const restoreTimers = patchGlobals({
      setTimeout: (callback: () => void) => {
        const id = nextId++;
        timers.set(id, callback);
        return { id, unref() {} } as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimeout: (handle: { id?: number } | number) => {
        const id = typeof handle === 'number' ? handle : handle?.id;
        if (id !== undefined) timers.delete(id);
      },
    });
    try {
      let calls = 0;
      const handler = definePrivateApiCoalescedEventHandler(
        () => {
          calls += 1;
          return new Promise(() => undefined);
        },
        { pendingMaxAgeMs: 5 }
      );

      void handler(createMockEvent());
      expect(calls).toBe(1);
      expect(timers.size).toBe(1);

      // Firing the expiry timer evicts the hung entry so a subsequent request starts fresh.
      for (const callback of Array.from(timers.values())) callback();
      void handler(createMockEvent());
      expect(calls).toBe(2);

      // Evict the second hung entry too so the shared coalescing map stays clean.
      for (const callback of Array.from(timers.values())) callback();
    } finally {
      restoreTimers();
    }
  });
});
