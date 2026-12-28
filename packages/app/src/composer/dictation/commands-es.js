// CraftCode Voice — comandos de voz y puntuación hablada en español.
// Módulo puro (sin DOM): se puede probar en Node.

export const normalize = (s) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,;:!?¡¿"]/g, '').replace(/\s+/g, ' ').trim();

// Frases que, dichas solas (como enunciado completo), ejecutan una acción.
export const ACTIONS = {
  undo:   ['borra eso', 'borrar eso', 'borra lo ultimo', 'borrar lo ultimo', 'deshaz eso', 'deshacer'],
  clear:  ['borra todo', 'borrar todo', 'limpia todo', 'limpiar todo', 'limpiar texto'],
  submit: ['enviar', 'enviar mensaje', 'envia el mensaje', 'enviar ahora', 'manda el mensaje', 'mandalo'],
  stop:   ['detener dictado', 'parar dictado', 'terminar dictado', 'deja de escuchar', 'para de escuchar'],
};

export function matchAction(text) {
  const n = normalize(text);
  for (const [name, phrases] of Object.entries(ACTIONS)) {
    if (phrases.includes(n)) return name;
  }
  return null;
}

// Marcadores internos para distinguir comillas de apertura y cierre durante la limpieza.
// Al final de processText se convierten en comillas rectas (").
const OPEN_Q = '\uE000';
const CLOSE_Q = '\uE001';

const SPOKEN = [
  [/\bpunto y aparte\b/gi, '.\n'],
  [/\bpunto y seguido\b/gi, '.'],
  [/\bpunto final\b/gi, '.'],
  [/\bpunto y coma\b/gi, ';'],
  [/\bdos puntos\b/gi, ':'],
  [/\bpuntos suspensivos\b/gi, '...'],
  [/\bnuevo p[aá]rrafo\b/gi, '\n\n'],
  [/\b(?:nueva|siguiente) l[ií]nea\b/gi, '\n'],
  [/\bsalto de l[ií]nea\b/gi, '\n'],
  [/\b(?:abre|abrir) par[eé]ntesis\b/gi, '('],
  [/\b(?:cierra|cerrar) par[eé]ntesis\b/gi, ')'],
  [/\b(?:abre|abrir) comillas\b/gi, OPEN_Q],
  [/\b(?:cierra|cerrar) comillas\b/gi, CLOSE_Q],
  [/\b(?:abre|abrir) interrogaci[oó]n\b/gi, '¿'],
  [/\b(?:cierra|cerrar) interrogaci[oó]n\b/gi, '?'],
  [/\b(?:abre|abrir) exclamaci[oó]n\b/gi, '¡'],
  [/\b(?:cierra|cerrar) exclamaci[oó]n\b/gi, '!'],
  [/\bcoma\b/gi, ','],
  [/\bpunto\s*$/gi, '.'], // "punto" solo al final del enunciado (evita romper "punto de vista")
];

function tidy(s) {
  return s
    .replace(/[ \t]+([.,;:?!)\]\uE001])/g, '$1')
    .replace(/([(¿¡\uE000\[])[ \t]+/g, '$1')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\.{4,}/g, '...');
}

const capAfterBreaks = (s) =>
  s
    // tras fin de oración, salto de línea o apertura (¿¡), saltando comillas/paréntesis
    .replace(/([.!?]\s+|\n|[¿¡])([¿¡\uE000("]*)(\p{Ll})/gu, (_, a, open, b) => a + open + b.toUpperCase())
    // al inicio del texto, si va precedido de signo de apertura (comilla, paréntesis, ¿, ¡)
    .replace(/^([ \t]*[¿¡\uE000("]+)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());

/** Convierte lo que oyó el navegador en texto listo para insertar. */
export function processText(raw, opts = {}) {
  let s = (raw || '').trim();
  if (opts.spokenPunctuation !== false) {
    for (const [re, rep] of SPOKEN) s = s.replace(re, rep);
    s = tidy(s);
  }
  if (opts.autoCapitalize !== false) s = capAfterBreaks(s);
  s = s.replace(/[\uE000\uE001]/g, '"');
  return s.replace(/^[ \t]+|[ \t]+$/g, '');
}

/** Devuelve el trozo exacto que hay que añadir a `prev` (espacio + mayúscula inicial si toca). */
export function joinPiece(prev, next, opts = {}) {
  if (!next) return '';
  let piece = next;
  const startsPunct = /^[.,;:?!)\]}\n]/.test(piece);
  const prevOpen = prev === '' || /[\s(¿¡\[{]$/.test(prev);
  if (!prevOpen && !startsPunct) piece = ' ' + piece;
  if (opts.autoCapitalize !== false) {
    // fin de oración aunque haya comillas/paréntesis de cierre: Hola." | como estas
    const sentenceStart = /^\s*$/.test(prev) || /[.!?¿¡]["'”»)\]]*\s*$/.test(prev) || /\n\s*$/.test(prev);
    if (sentenceStart) {
      // capitaliza saltando espacios y signos de apertura: ¿, ¡, ", «, (, [
      piece = piece.replace(/^(\s*[¿¡"«(\[]*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());
    }
  }
  return piece;
}
