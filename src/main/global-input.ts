import { logEvent } from './logger';

export interface GlobalKeyEvent {
  type: 'keydown' | 'keyup';
  /** 与浏览器 KeyboardEvent.code 一致，例如 KeyA / Digit1 / Space */
  code: string;
}

export interface GlobalMouseEvent {
  type: 'mousemove' | 'mousedown' | 'mouseup' | 'wheel';
  x: number;
  y: number;
  /** mousedown / mouseup 使用 */
  button?: 'Left' | 'Middle' | 'Right';
  /** wheel 使用，正负数表示滚动方向 */
  direction?: number;
}

export type GlobalInputEvent = GlobalKeyEvent | GlobalMouseEvent;

type Subscriber = (event: GlobalInputEvent) => void;

/** uiohook 键名 -> KeyboardEvent.code（名称不同或需要区分左右时使用） */
const NAMED_CODES: Record<string, string> = {
  Backspace: 'Backspace', Tab: 'Tab', Enter: 'Enter', CapsLock: 'CapsLock', Escape: 'Escape', Space: 'Space',
  PageUp: 'PageUp', PageDown: 'PageDown', End: 'End', Home: 'Home',
  ArrowLeft: 'ArrowLeft', ArrowUp: 'ArrowUp', ArrowRight: 'ArrowRight', ArrowDown: 'ArrowDown',
  Insert: 'Insert', Delete: 'Delete',
  Semicolon: 'Semicolon', Equal: 'Equal', Comma: 'Comma', Minus: 'Minus', Period: 'Period', Slash: 'Slash',
  Backquote: 'Backquote', BracketLeft: 'BracketLeft', Backslash: 'Backslash', BracketRight: 'BracketRight',
  Quote: 'Quote', NumLock: 'NumLock', ScrollLock: 'ScrollLock', PrintScreen: 'PrintScreen',
  Ctrl: 'ControlLeft', CtrlRight: 'ControlRight',
  Alt: 'AltLeft', AltRight: 'AltRight',
  Shift: 'ShiftLeft', ShiftRight: 'ShiftRight',
  Meta: 'MetaLeft', MetaRight: 'MetaRight',
};

function domCodeOf(name: string): string | null {
  if (/^[A-Z]$/.test(name)) return `Key${name}`;
  if (/^\d$/.test(name)) return `Digit${name}`;
  if (/^(F\d{1,2}|Numpad[A-Za-z0-9]+)$/.test(name)) return name;
  return NAMED_CODES[name] ?? null;
}

interface HookApi {
  uIOhook: {
    on(event: string, listener: (e: any) => void): void;
    removeAllListeners(): void;
    start(): void;
    stop(): void;
  };
  UiohookKey: Record<string, number>;
}

let hook: HookApi | null = null;
let unavailable = false;
let running = false;
let subscriber: Subscriber | null = null;
const codeByKeycode = new Map<number, string>();
const pressed = new Set<string>();
let lastMouseMove = 0;

function ensureHook(): HookApi | null {
  if (hook) return hook;
  if (unavailable) return null;
  try {
    // 延迟加载：原生模块缺失或平台不支持时不应影响应用启动
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('uiohook-napi') as HookApi;
    if (!mod?.uIOhook) throw new Error('uIOhook 不可用');
    for (const [name, keycode] of Object.entries(mod.UiohookKey || {})) {
      if (typeof keycode !== 'number' || codeByKeycode.has(keycode)) continue;
      const code = domCodeOf(name);
      if (code) codeByKeycode.set(keycode, code);
    }
    hook = mod;
    return hook;
  } catch (e: any) {
    unavailable = true;
    logEvent('WARN', 'global input unavailable', String(e?.message || e).slice(0, 200));
    return null;
  }
}

function emit(type: GlobalKeyEvent['type'], raw: { keycode: number }) {
  const code = codeByKeycode.get(raw.keycode);
  if (!code || !subscriber) return;
  if (type === 'keydown') {
    if (pressed.has(code)) return;
    pressed.add(code);
  } else {
    if (!pressed.has(code)) return;
    pressed.delete(code);
  }
  subscriber({ type, code });
}

function buttonOf(raw: any): GlobalMouseEvent['button'] {
  const value = Number(raw?.button);
  if (value === 1) return 'Left';
  if (value === 2) return 'Right';
  if (value === 3) return 'Middle';
  return 'Left';
}

function emitMouse(type: GlobalMouseEvent['type'], raw: any) {
  if (!subscriber) return;
  const now = Date.now();
  if (type === 'mousemove' && now - lastMouseMove < 16) return;
  if (type === 'mousemove') lastMouseMove = now;
  const event: GlobalMouseEvent = {
    type,
    x: Number(raw?.x) || 0,
    y: Number(raw?.y) || 0,
  };
  if (type === 'mousedown' || type === 'mouseup') event.button = buttonOf(raw);
  if (type === 'wheel') {
    const amount = Number(raw?.rotation ?? raw?.amount ?? raw?.clicks ?? 1);
    event.direction = amount === 0 ? 1 : Math.sign(amount);
  }
  subscriber(event);
}

const onDown = (raw: { keycode: number }) => emit('keydown', raw);
const onUp = (raw: { keycode: number }) => emit('keyup', raw);
const onMouseMove = (raw: any) => emitMouse('mousemove', raw);
const onMouseDown = (raw: any) => emitMouse('mousedown', raw);
const onMouseUp = (raw: any) => emitMouse('mouseup', raw);
const onWheel = (raw: any) => emitMouse('wheel', raw);

/** 是否已成功启动系统级键鼠钩子 */
export function isGlobalInputRunning(): boolean {
  return running;
}

export function startGlobalInput(listener: Subscriber): boolean {
  subscriber = listener;
  if (running) return true;
  const api = ensureHook();
  if (!api) return false;
  try {
    api.uIOhook.on('keydown', onDown);
    api.uIOhook.on('keyup', onUp);
    api.uIOhook.on('mousemove', onMouseMove);
    api.uIOhook.on('mousedown', onMouseDown);
    api.uIOhook.on('mouseup', onMouseUp);
    api.uIOhook.on('wheel', onWheel);
    api.uIOhook.start();
    running = true;
    logEvent('INFO', 'global input hook started');
    return true;
  } catch (e: any) {
    logEvent('WARN', 'global input hook failed', String(e?.message || e).slice(0, 200));
    try { api.uIOhook.removeAllListeners(); api.uIOhook.stop(); } catch { /* ignore */ }
    running = false;
    return false;
  }
}

export function stopGlobalInput(): void {
  subscriber = null;
  pressed.clear();
  if (!running || !hook) return;
  try {
    hook.uIOhook.removeAllListeners();
    hook.uIOhook.stop();
  } catch { /* ignore */ }
  running = false;
  logEvent('INFO', 'global input hook stopped');
}
