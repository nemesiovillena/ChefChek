import { inflateSync } from "zlib";

/**
 * Texto legible de un PDF de pdfkit, para las aserciones de los tests.
 *
 * Los PDF llevan Geist embebida: el texto va como códigos de glifo en hex
 * (<0012003a…>) y cada fuente trae su tabla ToUnicode (código → letra). Se
 * inflan los objetos, se lee la tabla de cada fuente y se decodifican las
 * cadenas del contenido con la fuente activa (operador Tf). Las cadenas de
 * una fuente sin tabla se leen como Latin-1. Las palabras se concatenan sin
 * separador, igual que las escribe pdfkit.
 */
export function pdfText(buf: Buffer): string {
  const raw = buf.toString("latin1");
  const objects = new Map<string, { dict: string; stream: string | null }>();
  const objRe = /(\d+) 0 obj\s*([\s\S]*?)endobj/g;
  let m: RegExpExecArray | null;
  while ((m = objRe.exec(raw)) !== null) {
    const body = m[2];
    const s = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body);
    let stream: string | null = null;
    if (s) {
      try {
        stream = inflateSync(Buffer.from(s[1], "latin1")).toString("latin1");
      } catch {
        stream = s[1];
      }
    }
    objects.set(m[1], { dict: s ? body.slice(0, s.index) : body, stream });
  }

  // Fuente (nº de objeto) → tabla ToUnicode.
  const cmapOf = new Map<string, Map<number, string>>();
  for (const [id, obj] of objects) {
    const ref = /\/ToUnicode (\d+) 0 R/.exec(obj.dict);
    const cmap = ref && objects.get(ref[1])?.stream;
    if (cmap) {
      cmapOf.set(id, parseToUnicode(cmap));
    }
  }
  // Nombre en los recursos de página (/F1) → nº de objeto de la fuente.
  const fontRef = new Map<string, string>();
  for (const obj of objects.values()) {
    const fonts = /\/Font\s*<<([\s\S]*?)>>/.exec(obj.dict);
    if (!fonts) continue;
    for (const f of fonts[1].matchAll(/\/(\S+?) (\d+) 0 R/g)) {
      fontRef.set(f[1], f[2]);
    }
  }

  let out = "";
  for (const obj of objects.values()) {
    if (!obj.stream || !/\bBT\b/.test(obj.stream)) continue;
    let cmap: Map<number, string> | undefined;
    const tok =
      /\/(\S+)\s+[\d.]+\s+Tf|<([0-9A-Fa-f\s]*)>|\(((?:[^()\\]|\\.)*)\)/g;
    let t: RegExpExecArray | null;
    while ((t = tok.exec(obj.stream)) !== null) {
      if (t[1] !== undefined) {
        const ref = fontRef.get(t[1]);
        cmap = ref ? cmapOf.get(ref) : undefined;
      } else if (t[2] !== undefined) {
        const hex = t[2].replace(/\s+/g, "");
        if (cmap) {
          for (let i = 0; i + 4 <= hex.length; i += 4) {
            out += cmap.get(parseInt(hex.slice(i, i + 4), 16)) ?? "";
          }
        } else {
          out += Buffer.from(hex, "hex").toString("latin1");
        }
      } else if (t[3] !== undefined) {
        out += t[3].replace(/\\([()\\])/g, "$1");
      }
    }
  }
  return out;
}

/** Tabla código → texto de un CMap ToUnicode (bfchar y bfrange). */
function parseToUnicode(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  // Una ligadura (fi) son varias letras: <0066 0069>.
  const utf16 = (spaced: string) => {
    const hex = spaced.replace(/\s+/g, "");
    let s = "";
    for (let i = 0; i + 4 <= hex.length; i += 4) {
      s += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    }
    return s;
  };
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const e of block[1].matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f\s]+)>/g,
    )) {
      map.set(parseInt(e[1], 16), utf16(e[2]));
    }
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const entry =
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:\[([^\]]*)\]|<([0-9A-Fa-f]+)>)/g;
    for (const e of block[1].matchAll(entry)) {
      const start = parseInt(e[1], 16);
      const end = parseInt(e[2], 16);
      if (e[3] !== undefined) {
        const values = [...e[3].matchAll(/<([0-9A-Fa-f\s]*)>/g)];
        values.forEach((v, i) => map.set(start + i, utf16(v[1])));
      } else {
        const first = parseInt(e[4]!, 16);
        for (let c = start; c <= end; c++) {
          map.set(c, String.fromCharCode(first + c - start));
        }
      }
    }
  }
  return map;
}
