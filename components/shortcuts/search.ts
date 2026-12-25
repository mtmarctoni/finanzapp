import { findTarget } from './targets';

// A page that is about to change, or the grey boxes of the next one. A row that
// is being saved is busy too, but its page is there.
const LOADING =
  'main[aria-busy="true"], main [aria-busy="true"]:not([data-shortcut-row])';

const searchField = () => findTarget('search') as HTMLInputElement | null;

/** The text in the field gets selected, so that new text replaces it. */
function goInto(field: HTMLInputElement) {
  field.focus();
  field.select();
}

/** Goes to the search field of the page. False when it has none. */
export function focusSearch(): boolean {
  const field = searchField();
  if (field) goInto(field);
  else if (document.querySelector(LOADING)) typeAhead();
  else return false;
  return true;
}

/**
 * Searches for text that is only typed so far: the rows on screen are still
 * those of the search before. False when the rows match the text.
 */
export function sendSearch(): boolean {
  const field = searchField();
  // Without a form the list filters while one types.
  if (!field?.form) return false;
  const sent = new URLSearchParams(window.location.search).get('search') ?? '';
  if (field.value === sent) return false;
  field.form.requestSubmit();
  return true;
}

/**
 * The search field comes with the page. Until then a field out of sight takes
 * what is typed. Else those letters would act as keys: the "a" of "alquiler"
 * opens the Asistente, and Enter sends it the rest.
 */
function typeAhead() {
  const early = document.createElement('input');
  early.setAttribute('aria-label', 'Buscar');
  early.autocomplete = 'off';
  early.className = 'fixed left-0 top-0 h-px w-px opacity-0';
  let enterWasLast = false;
  early.addEventListener('keydown', (event) => {
    enterWasLast = event.key === 'Enter';
  });

  const observer = new MutationObserver(() => {
    const field = searchField();
    if (field) {
      const text = early.value;
      goInto(field);
      if (text) {
        field.setRangeText(text, 0, field.value.length, 'end');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (enterWasLast) field.form?.requestSubmit();
    } else if (!document.querySelector(LOADING)) {
      early.blur();
    }
  });
  early.addEventListener('blur', () => {
    observer.disconnect();
    early.remove();
  });

  document.body.append(early);
  early.focus();
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ['aria-busy'],
  });
}
