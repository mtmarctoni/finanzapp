/** The letter that opens each page, pressed after G. */
export const GO_KEYS: { key: string; name: string; href: string }[] = [
  { key: 'i', name: 'Inicio', href: '/dashboard' },
  { key: 'r', name: 'Registros', href: '/records' },
  { key: 'a', name: 'Análisis', href: '/analytics' },
  { key: 'e', name: 'Recurrentes', href: '/recurring' },
  { key: 'f', name: 'Caja fuerte', href: '/safebox' },
  { key: 'c', name: 'Cripto', href: '/investment/crypto' },
  { key: 't', name: 'Capturas', href: '/records/captures' },
  { key: 'p', name: 'Perfil', href: '/user' },
];

/** How long G waits for its letter. */
export const GO_WAIT_MS = 1500;
