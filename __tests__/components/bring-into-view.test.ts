import { bringIntoView } from '@/components/bring-into-view';

const FRAME_MS = 16;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('scrolls after the frame in which the browser scrolls to the cursor', () => {
  const message = document.createElement('p');
  message.scrollIntoView = jest.fn();
  bringIntoView(message);

  jest.advanceTimersByTime(FRAME_MS);
  expect(message.scrollIntoView).not.toHaveBeenCalled();
  jest.advanceTimersByTime(FRAME_MS);
  expect(message.scrollIntoView).toHaveBeenCalledTimes(1);
});
