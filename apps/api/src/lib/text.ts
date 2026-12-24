/** Frases en español que se arman con datos: cuántos, cuáles y a qué teléfono. */

const list = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

/** "1 persona", "3 personas". */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "media hora", "1 hora", "2.5 horas". */
export const hoursText = (hours: number): string => (hours === 0.5 ? "media hora" : plural(hours, "hora", "horas"));

/** "Bitácora, Rondines y Extintor". Con `max`, el resto se resume: "Bitácora, Rondines y 3 más". */
export function listText(items: string[], max = Infinity): string {
  return items.length > max ? list.format([...items.slice(0, max), `${items.length - max} más`]) : list.format(items);
}

/** Los primeros `max` caracteres, sin dejar un emoji partido: la base no acepta la mitad de uno. */
export const cutText = (text: string, max: number): string => text.slice(0, max).replace(/[\ud800-\udbff]$/, "");

/** Pone el punto final, salvo que ya acabe en uno: "a las 5:30 p.m." no lleva dos. */
export const sentence = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

/** 92.5 se escribe "92.5%" y 80 se escribe "80%", igual que en la web. Nunca redondea hacia arriba: 79.96 no puede leerse como 80. */
export function percentText(value: number): string {
  return `${Math.floor(value * 10 + 1e-9) / 10}%`;
}

/**
 * Celular en solo dígitos: 10 si es de México, con lada de país si es de otro lado.
 * Null si no parece un teléfono, o si trae extensión: con todos sus dígitos juntos sería el
 * número de alguien más.
 */
export function normalizePhone(value: string | null | undefined): string | null {
  if (/\d\s*(?:extensi[oó]n|ext|x)[\s.:]*\d/i.test(value ?? "")) {
    return null;
  }
  const digits = (value ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (digits.length === 12 && digits.startsWith("52")) {
    return digits.slice(2);
  }
  // Forma antigua de los celulares: 52 1 y diez dígitos.
  if (digits.length === 13 && digits.startsWith("521")) {
    return digits.slice(3);
  }
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** Abre WhatsApp con el mensaje ya escrito. Null si no hay a qué número. */
export function whatsappUrl(phone: string | null | undefined, message: string): string | null {
  const digits = normalizePhone(phone);
  if (!digits) {
    return null;
  }
  return `https://wa.me/${digits.length === 10 ? `52${digits}` : digits}?text=${encodeURIComponent(message)}`;
}
