import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { fakeSocket } from './fake-socket';

// No real WebSocket in tests: the app talks to a fake that tests can drive.
vi.mock('../lib/realtime', () => ({ getSocket: () => fakeSocket }));

afterEach(() => {
  cleanup();
  fakeSocket.reset();
});
