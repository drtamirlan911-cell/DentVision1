import { test, expect } from '@playwright/test'
import { isExpectedOptionalReadNavigationCancellation } from '../helpers/expected-navigation-cancellation'

const API_BASE_URL = process.env.VITE_API_URL || 'http://127.0.0.1:3001'

test('only an aborted optional AI history GET is classified as a navigation cancellation', () => {
  expect(isExpectedOptionalReadNavigationCancellation(
    'GET',
    API_BASE_URL + '/api/ai/history?workspace=clinic',
    'net::ERR_ABORTED',
    API_BASE_URL,
  )).toBe(true)

  expect(isExpectedOptionalReadNavigationCancellation(
    'GET',
    API_BASE_URL + '/api/ai/history',
    'Load request cancelled',
    API_BASE_URL,
  )).toBe(true)

  expect(isExpectedOptionalReadNavigationCancellation(
    'POST',
    API_BASE_URL + '/api/ai/history',
    'net::ERR_ABORTED',
    API_BASE_URL,
  )).toBe(false)

  expect(isExpectedOptionalReadNavigationCancellation(
    'GET',
    API_BASE_URL + '/api/crm/price-list',
    'net::ERR_ABORTED',
    API_BASE_URL,
  )).toBe(false)

  expect(isExpectedOptionalReadNavigationCancellation(
    'GET',
    'https://untrusted.example/api/ai/history',
    'net::ERR_ABORTED',
    API_BASE_URL,
  )).toBe(false)

  expect(isExpectedOptionalReadNavigationCancellation(
    'GET',
    API_BASE_URL + '/api/ai/history',
    'net::ERR_CONNECTION_RESET',
    API_BASE_URL,
  )).toBe(false)
})
