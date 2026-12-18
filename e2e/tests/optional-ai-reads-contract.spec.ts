import { test, expect } from '@playwright/test';
import {
  isExpectedOptionalReadNavigationCancellation,
  isNonBlockingOptionalAiRead,
} from '../helpers/expected-navigation-cancellation';

const API_BASE = 'http://127.0.0.1:3001';

test('only the two optional AI GET reads are excluded from route-idle tracking', () => {
  expect(isNonBlockingOptionalAiRead('GET', API_BASE + '/api/ai/history', API_BASE)).toBe(true);
  expect(isNonBlockingOptionalAiRead('GET', API_BASE + '/api/ai/proactive', API_BASE)).toBe(true);

  expect(isNonBlockingOptionalAiRead('POST', API_BASE + '/api/ai/history', API_BASE)).toBe(false);
  expect(isNonBlockingOptionalAiRead('GET', API_BASE + '/api/ai/query', API_BASE)).toBe(false);
  expect(isNonBlockingOptionalAiRead('GET', 'https://other.example/api/ai/history', API_BASE)).toBe(false);
  expect(isNonBlockingOptionalAiRead('GET', '/api/ai/history', API_BASE)).toBe(false);
});

test('only aborts of those optional reads are classified as expected', () => {
  expect(isExpectedOptionalReadNavigationCancellation('GET', API_BASE + '/api/ai/history', 'net::ERR_ABORTED', API_BASE)).toBe(true);
  expect(isExpectedOptionalReadNavigationCancellation('GET', API_BASE + '/api/ai/proactive', 'AbortError: The operation was aborted', API_BASE)).toBe(true);

  expect(isExpectedOptionalReadNavigationCancellation('GET', API_BASE + '/api/ai/proactive', 'HTTP 500', API_BASE)).toBe(false);
  expect(isExpectedOptionalReadNavigationCancellation('POST', API_BASE + '/api/ai/history', 'net::ERR_ABORTED', API_BASE)).toBe(false);
  expect(isExpectedOptionalReadNavigationCancellation('GET', API_BASE + '/api/ai/query', 'net::ERR_ABORTED', API_BASE)).toBe(false);
  expect(isExpectedOptionalReadNavigationCancellation('GET', 'https://other.example/api/ai/history', 'net::ERR_ABORTED', API_BASE)).toBe(false);
});
