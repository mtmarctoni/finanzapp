'use client';

import type { NewSafeboxMovement, SafeboxState } from '@/types/finance';

/** The server says no, with a reason written for the person. */
export class SafeboxRequestError extends Error {}

async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const response = await fetch(`${baseUrl}${path}`, init);
  if (response.ok) return response;

  const body = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  // Every other answer has its message in English, for the logs.
  if (body?.error && (response.status === 404 || response.status === 409)) {
    throw new SafeboxRequestError(body.error);
  }
  throw new Error(body?.error ?? `API error: ${response.status}`);
}

/** The cash now and every row. Null when it could not be loaded. */
export async function getSafebox(): Promise<SafeboxState | null> {
  try {
    const response = await apiFetch('/api/safebox');
    return (await response.json()) as SafeboxState;
  } catch (error) {
    console.error('API Error:', error);
    return null;
  }
}

/** Throws a `SafeboxRequestError` when the cash would drop below zero. */
export async function createSafeboxMovement(
  input: NewSafeboxMovement,
): Promise<void> {
  await apiFetch('/api/safebox/movements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Throws a `SafeboxRequestError` when the cash would drop below zero. */
export async function deleteSafeboxMovement(id: string): Promise<void> {
  await apiFetch(`/api/safebox/movements/${id}`, { method: 'DELETE' });
}
