import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { openChat } from '@/components/ai/chat-events';
import { ChatWidget } from '@/components/ai/ChatWidget';

let mockStatus = 'ready';
let mockError: Error | undefined;
let mockMessages: object[] = [];
const mockSendMessage = jest.fn();

jest.mock('@ai-sdk/react', () => ({
  useChat: () => ({
    messages: mockMessages,
    status: mockStatus,
    error: mockError,
    sendMessage: mockSendMessage,
    setMessages: jest.fn(),
    clearError: jest.fn(),
  }),
}));

jest.mock('ai', () => ({
  DefaultChatTransport: jest.fn(),
}));

let mockSession = 'authenticated';
jest.mock('next-auth/react', () => ({
  useSession: () => ({ status: mockSession, data: null }),
}));

jest.mock('@/components/ai/PaidFallbackDialog', () => ({
  PaidFallbackDialog: () => null,
}));

jest.mock('@/components/ai/ChatMessage', () => ({
  ChatMessage: () => null,
}));

const field = () =>
  screen.getByRole<HTMLInputElement>('textbox', {
    name: 'Mensaje para el asistente',
  });
const panel = () =>
  screen.queryByRole('dialog', { name: 'Asistente financiero' });

function stubTouchScreen() {
  window.matchMedia = jest.fn((query: string) => ({
    matches: query === '(pointer: coarse)',
  })) as unknown as typeof window.matchMedia;
}

/** Opens the panel with the focus on a button of the page, and returns that button. */
function openFromPage() {
  render(
    <>
      <button>Fila</button>
      <button>Otra fila</button>
      <ChatWidget />
    </>,
  );
  const opener = screen.getByRole('button', { name: 'Fila' });
  opener.focus();
  act(() => openChat());
  return opener;
}

describe('ChatWidget', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn();
  });

  beforeEach(() => {
    jest.useFakeTimers();
    mockStatus = 'ready';
    mockError = undefined;
    mockMessages = [];
    mockSession = 'authenticated';
    mockSendMessage.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('opens while the app still asks who is signed in', () => {
    mockSession = 'loading';
    render(<ChatWidget />);
    act(() => openChat());
    expect(field()).toHaveFocus();
  });

  it('stays away when nobody is signed in', () => {
    mockSession = 'unauthenticated';
    render(<ChatWidget />);
    act(() => openChat());
    expect(panel()).toBeNull();
  });

  it('gives the message input an accessible name', () => {
    render(<ChatWidget />);
    act(() => openChat());

    expect(
      screen.getByRole('textbox', { name: 'Mensaje para el asistente' }),
    ).toBeInTheDocument();
  });

  it('keeps the keys of the app out, so Cmd+Enter saves nothing behind it', () => {
    render(<ChatWidget />);
    act(() => openChat());

    expect(
      screen.getByRole('dialog', { name: 'Asistente financiero' }),
    ).toHaveAttribute('data-shortcuts', 'off');
  });

  it('can hold the focus itself, for a click on plain text in it', () => {
    openFromPage();

    expect(panel()).toHaveAttribute('tabindex', '-1');
  });

  it('has the cursor in its field as soon as it opens', () => {
    openFromPage();

    expect(field()).toHaveFocus();
  });

  it('puts the cursor in its field again when it is already open', () => {
    const opener = openFromPage();
    screen.getByRole('button', { name: 'Cerrar chat' }).focus();
    act(() => openChat());

    expect(field()).toHaveFocus();
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(opener).toHaveFocus();
  });

  it('waits a moment before it takes the cursor on a touch screen', () => {
    stubTouchScreen();
    const opener = openFromPage();

    expect(opener).toHaveFocus();
    act(() => jest.advanceTimersByTime(100));
    expect(field()).toHaveFocus();
  });

  it('closes with Esc and gives the focus back', () => {
    const opener = openFromPage();
    fireEvent.keyDown(field(), { key: 'Escape' });

    expect(panel()).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('closes with the X and gives the focus back', () => {
    const opener = openFromPage();
    const close = screen.getByRole('button', { name: 'Cerrar chat' });
    close.focus();
    fireEvent.click(close);

    expect(panel()).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('focuses nothing on closing on a touch screen', () => {
    stubTouchScreen();
    openFromPage();
    act(() => jest.advanceTimersByTime(100));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar chat' }));

    expect(document.body).toHaveFocus();
  });

  it('stays open when something inside has already used Esc', () => {
    openFromPage();
    const input = field();
    input.addEventListener('keydown', (event) => event.preventDefault());
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(panel()).toBeInTheDocument();
  });

  it('stays open when Esc belongs to an input method', () => {
    openFromPage();
    fireEvent.keyDown(field(), { key: 'Escape', isComposing: true });

    expect(panel()).toBeInTheDocument();
  });

  it('stays open when Esc is pressed outside of it', () => {
    const opener = openFromPage();
    opener.focus();
    fireEvent.keyDown(opener, { key: 'Escape' });

    expect(panel()).toBeInTheDocument();
  });

  it('leaves the focus where it is when the page has it on closing', () => {
    openFromPage();
    const other = screen.getByRole('button', { name: 'Otra fila' });
    other.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar chat' }));

    expect(panel()).not.toBeInTheDocument();
    expect(other).toHaveFocus();
  });

  it('keeps its field usable while it answers', () => {
    mockStatus = 'streaming';
    openFromPage();
    const input = field();

    expect(input).toBeEnabled();
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: 'hola' } });
    fireEvent.submit(input);
    expect(mockSendMessage).not.toHaveBeenCalled();
    expect(input).toHaveValue('hola');
  });

  it('has the cursor in its field after sending with the button', () => {
    openFromPage();
    const input = field();
    fireEvent.change(input, { target: { value: 'hola' } });
    // The send button has only an icon, so no name to find it by.
    const send = within(input.closest('form') as HTMLElement).getByRole(
      'button',
    );
    send.focus();
    fireEvent.click(send);

    expect(mockSendMessage).toHaveBeenCalledWith({ text: 'hola' });
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });

  it('closes the on-screen keyboard after sending on a touch screen', () => {
    stubTouchScreen();
    openFromPage();
    act(() => jest.advanceTimersByTime(100));
    const input = field();
    fireEvent.change(input, { target: { value: 'hola' } });
    fireEvent.submit(input);

    expect(mockSendMessage).toHaveBeenCalledWith({ text: 'hola' });
    expect(input).not.toHaveFocus();
  });

  it.each(['Limpiar', 'Cerrar'])(
    'takes the cursor back to its field after "%s"',
    (name) => {
      mockError = new Error('Sin conexión');
      mockMessages = [{ id: '1' }];
      openFromPage();
      const button = screen.getByRole('button', { name });
      button.focus();
      fireEvent.click(button);

      expect(field()).toHaveFocus();
    },
  );
});
