import { fetchWithTimeout } from '@cynnix-studios/game-foundation';

import { feedbackCall, troubleOf } from './api';

jest.mock('@cynnix-studios/game-foundation', () => ({ fetchWithTimeout: jest.fn() }));
jest.mock('@cynnix-studios/supabase', () => ({ getSupabasePublicEnv: () => ({ url: 'https://db.example/', anonKey: 'public-key' }) }));

const answers = (status: number, body: string) =>
  jest.mocked(fetchWithTimeout).mockResolvedValue(new Response(body, { status }));
const trouble = () => feedbackCall('hello', { p_key: 'k' }).then(() => 'none', troubleOf);

test('asks by name, with the public key only: the personal key is in the question', async () => {
  answers(200, '{"name":"Anna"}');
  await expect(feedbackCall('hello', { p_key: 'k' })).resolves.toEqual({ name: 'Anna' });
  const [address, request] = jest.mocked(fetchWithTimeout).mock.calls[0]!;
  expect(address).toBe('https://db.example/rest/v1/rpc/sudoku_feedback_hello');
  expect(request?.headers).toEqual({ 'content-type': 'application/json', apikey: 'public-key' });
  expect(request?.body).toBe('{"p_key":"k"}');
});

test('without a key it asks as the player who is signed in, who may not be on the list', async () => {
  answers(200, 'null');
  await expect(feedbackCall('hello', { p_key: null }, undefined, 'their-token').then(() => 'none', troubleOf)).resolves.toBe('noAccess');
  const [, request] = jest.mocked(fetchWithTimeout).mock.lastCall!;
  expect(request?.headers).toEqual({ 'content-type': 'application/json', apikey: 'public-key', authorization: 'Bearer their-token' });
  expect(request?.body).toBe('{"p_key":null}');
});

test.each([
  [403, '{"code":"PT403"}', 'noAccess'],
  [404, '{"code":"PT404"}', 'changed'],
  [409, '{"code":"PT409"}', 'changed'],
  [429, '{"code":"PT429"}', 'tooMany'],
  // A firewall, a function that isn't there yet, or a page instead of an answer: the link is still good.
  [403, '<html>Blocked</html>', 'failed'],
  [404, '{"code":"PGRST202"}', 'failed'],
  [401, '{"code":"42501"}', 'failed'],
  [502, '', 'failed'],
  [200, '<html>', 'failed'],
])('%i %s is %s', async (status, body, expected) => {
  answers(status, body);
  await expect(trouble()).resolves.toBe(expected);
});

test('no answer at all is the connection', async () => {
  jest.mocked(fetchWithTimeout).mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(trouble()).resolves.toBe('offline');
});
