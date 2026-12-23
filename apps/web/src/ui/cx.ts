/** Junta clases y se salta las que no aplican. */
export const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(" ");
