// @ts-check
// Keyboard shortcuts: a pure key -> action table, and the document-level listener around it.

/** @typedef {'confirm' | 'escape' | 'toggle' | 'prev' | 'next' | 'back30' | 'forward30' | 'start' | 'end' | 'faster' | 'slower' | 'mute' | 'postcard' | 'fullscreen' | 'help'} KeyAction */

/** What the "?" sheet lists. @type {{ keys: string[], label: string }[]} */
export const SHORTCUTS = [
  { keys: ['Space'], label: 'Play or pause' },
  { keys: ['←', '→'], label: 'One commit back or forward' },
  { keys: ['Shift', '← →'], label: '30 days back or forward' },
  { keys: ['Home', 'End'], label: 'Jump to the start or end' },
  { keys: ['↑', '↓'], label: 'Faster or slower' },
  { keys: ['M'], label: 'Mute or unmute' },
  { keys: ['P'], label: 'Save a postcard' },
  { keys: ['F'], label: 'Fullscreen' },
  { keys: ['?'], label: 'This sheet' },
];

/** @param {{ key: string, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} event @returns {KeyAction | null} */
export function resolveKey(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const shift = Boolean(event.shiftKey);
  switch (event.key) {
    case ' ':
    case 'Spacebar':
      return 'toggle';
    case 'Enter':
      return 'confirm';
    case 'Escape':
      return 'escape';
    case 'ArrowLeft':
      return shift ? 'back30' : 'prev';
    case 'ArrowRight':
      return shift ? 'forward30' : 'next';
    case 'Home':
      return 'start';
    case 'End':
      return 'end';
    case 'ArrowUp':
    case '+':
    case '=':
      return 'faster';
    case 'ArrowDown':
    case '-':
    case '_':
      return 'slower';
    case 'm':
    case 'M':
      return 'mute';
    case 'p':
    case 'P':
      return 'postcard';
    case 'f':
    case 'F':
      return 'fullscreen';
    case '?':
      return 'help';
    default:
      return null;
  }
}

/** @param {EventTarget | null} target */
export function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName);
}

/** Elements that already turn Space and Enter into a click. @param {EventTarget | null} target */
function isActivatable(target) {
  return target instanceof Element && target.closest('button, a[href], summary') !== null;
}

const REPEATABLE = new Set(['prev', 'next', 'back30', 'forward30', 'faster', 'slower']);

/**
 * @param {object} options
 * @param {() => 'intro' | 'sheet' | 'main'} options.mode
 * @param {Partial<Record<KeyAction | 'begin' | 'beginSilent', () => void>>} options.handlers
 * @returns {() => void} unbind
 */
export function bindKeyboard({ mode, handlers }) {
  /** @param {KeyboardEvent} event */
  const onKeyDown = (event) => {
    if (event.defaultPrevented || isTypingTarget(event.target)) return;
    const action = resolveKey(event);
    if (!action) return;
    const current = mode();

    if (current === 'intro') {
      if (action === 'escape') handlers.beginSilent?.();
      else if (action === 'toggle' || action === 'confirm') {
        if (isActivatable(event.target)) return;
        handlers.begin?.();
      } else return;
      event.preventDefault();
      return;
    }
    if (current === 'sheet') {
      if (action === 'help' || action === 'escape') {
        event.preventDefault();
        handlers.help?.();
      }
      return;
    }

    if (action === 'confirm' || action === 'escape') return;
    if (action === 'toggle' && isActivatable(event.target)) return;
    if (event.repeat && !REPEATABLE.has(action)) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    handlers[action]?.();
  };
  document.addEventListener('keydown', onKeyDown);
  return () => document.removeEventListener('keydown', onKeyDown);
}
