/**
 * Selects the border class for a form field based on its error state.
 *
 * @param hasError - Whether the field has a validation error.
 * @param defaultBorder - Fallback border class when valid.
 * @returns Tailwind border class string.
 */
export function fieldBorder(hasError: boolean, defaultBorder: string): string {
  return hasError ? 'border-red-500' : defaultBorder;
}
