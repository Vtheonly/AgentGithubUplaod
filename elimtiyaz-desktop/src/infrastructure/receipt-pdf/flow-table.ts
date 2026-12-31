import { saveSchoolPdf } from "./shared";
import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { PAGE_W, PAGE_H, CONTENT_W as W, MARGIN as X } from "./shared";

const ink = rgb(0.075, 0.17, 0.27),
  teal = rgb(0.01, 0.38, 0.69),
  muted = rgb(0.3, 0.39, 0.46),
  pale = rgb(0.91, 0.96, 1),
  paper = rgb(0.97, 0.98, 0.99);
const top = PAGE_H - 78,
  bottom = 65,
  leading = 12,
  pad = 6,
  size = 9;
type Column = { title: string; minWidth?: number; numeric?: boolean; weight?: number };

// Every table is measured before drawing. Only a row taller than a fresh
// page can split. Its continuation consumes the same columns and header.
export async function flowDocument(issued: string, sample = false, mode: "family" | "report" = "family") {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());
  // Keep Latin text searchable. For a script outside WinAnsi, let the
  // Electron renderer shape the entire line with the OS fonts, including RTL.
  const native = (s: string) =>
    Array.from(s).every((c) => supported.has(c.codePointAt(0)!));
  const clean = (s: string) => s.normalize("NFC").replace(/\s+/gu, " ").trim();
  let page: PDFPage,
    y = top;
  let canvas: HTMLCanvasElement | OffscreenCanvas | undefined;
  const images: Promise<void>[] = [];
  function context(b: boolean, n: number) {
    if (typeof document === "undefined" && typeof OffscreenCanvas === "undefined")
      throw Error("Ce texte nécessite les polices de l’application Desktop.");
    canvas ??= typeof document === "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Police système indisponible.");
    ctx.font =
      (b ? "bold " : "") +
      n +
      'px "DejaVu Sans", "Segoe UI", "Noto Sans Arabic", sans-serif';
    return ctx;
  }
  const width = (s: string, b = false, n = size) =>
    native(s)
      ? (b ? bold : regular).widthOfTextAtSize(s, n)
      : context(b, n).measureText(s).width;
  function put(
    s: string,
    x: number,
    baseline: number,
    b = false,
    n = size,
    color = ink,
  ) {
    if (!s) return;
    if (native(s)) {
      page.drawText(s, {
        x,
        y: baseline,
        size: n,
        font: b ? bold : regular,
        color,
      });
      return;
    }
    const w = width(s, b, n),
      scale = 4;
    const target = page;
    canvas!.width = Math.ceil((w + 2) * scale);
    canvas!.height = Math.ceil(n * 1.6 * scale);
    const ctx = context(b, n);
    ctx.scale(scale, scale);
    ctx.fillStyle =
      "rgb(" +
      [color.red, color.green, color.blue]
        .map((v) => Math.round(v * 255))
        .join(",") +
      ")";
    ctx.textAlign = "left";
    ctx.fillText(s, 1, n * 1.15);
    const png = "convertToBlob" in canvas!
      ? canvas.convertToBlob().then(blob => blob.arrayBuffer())
      : Promise.resolve(canvas!.toDataURL());
    images.push(
      png.then(data => doc.embedPng(data)).then((img) =>
        target.drawImage(img, {
          x: x - 1,
          y: baseline - 0.45 * n,
          width: img.width / scale,
          height: img.height / scale,
        }),
      ),
    );
  }
  function box(base: number, h: number, color: ReturnType<typeof rgb>) {
    page.drawRectangle({ x: X, y: base, width: W, height: h, color });
  }
  function next() {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = top;
    put("EL-IMTIYAZ", X + 65, y + 31, true, 15, ink);
    put(
      sample ? "SPÉCIMEN   /   DONNÉES FICTIVES" : "ADMINISTRATION SCOLAIRE",
      X + 168,
      y + 32,
      true,
      8,
      teal,
    );
    const date = "Émis le " + issued;
    put(date, X + W - width(date), y + 32, false, size, muted);
    box(y + 16, 2, teal);
    page.drawRectangle({x:X,y:y+16,width:56,height:2,color:rgb(1,0.43,0.02)});
  }
  next();
  function wrap(value: string, w: number, b = false, n = size) {
    const lines: string[] = [];
    for (const para of value.split("\n")) {
      let line = "";
      for (const word of clean(para).split(" ")) {
        const candidate = line ? line + " " + word : word;
        if (width(candidate, b, n) <= w) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = "";
        for (const c of word) {
          if (width(line + c, b, n) > w) {
            lines.push(line);
            line = "";
          }
          line += c;
        }
      }
      lines.push(line);
    }
    return lines;
  }
  function paragraph(s: string, n = 10, b = false, color = ink) {
    for (const line of wrap(s, W, b, n)) {
      if (y < bottom + n + 5) next();
      put(line, X, y - n, b, n, color);
      y -= n + 4;
    }
    y -= 4;
  }
  function table(
    title: string,
    cols: Column[],
    rows: string[][],
    emphasizeLast = false,
    tail = 0,
  ) {
    if (!rows.length) return;
    const desired = cols.map(
      (c, j) =>
        rows.reduce(
          (m, r) =>
            Math.max(
              m,
              ...r[j].split("\n").map((v) => width(clean(v), !!c.numeric)),
            ),
          width(c.title, true),
        ) +
        2 * pad,
    );
    const minimum = cols.map((c, j) =>
      Math.min(desired[j], c.minWidth ?? (c.numeric ? W / cols.length : 52)),
    );
    const spare = W - minimum.reduce((a, b) => a + b, 0);
    const demand = cols.map(
      (c, j) =>
        Math.max(1, Math.min(W * 0.55, desired[j]) - minimum[j]) *
        (c.weight ?? 1),
    );
    const total = demand.reduce((a, b) => a + b, 0);
    const widths = minimum.map((v, j) => v + (spare * demand[j]) / total);
    const layout = (cells: string[], header = false, strong = false) =>
      cells.map((v, j) =>
        wrap(v, widths[j] - 2 * pad, header || strong || !!cols[j].numeric),
      );
    const header = layout(
      cols.map((c) => c.title),
      true,
    );
    const count = (cells: string[][]) =>
      Math.max(...cells.map((c) => c.length));
    const height = (lines: number) => lines * leading + 2 * pad;
    const heading = 29 + height(count(header));
    function draw(
      cells: string[][],
      lines: number,
      fill: ReturnType<typeof rgb>,
      head = false,
      strong = false,
    ) {
      const h = height(lines);
      box(y - h, h, fill);
      let x = X;
      cells.forEach((cell, j) => {
        const right = cols[j].numeric,
          b = head || strong || !!right;
        cell.forEach((s, k) =>
          put(
            s,
            right ? x + widths[j] - pad - width(s, b) : x + pad,
            y - pad - size - k * leading,
            b,
            size,
            head ? rgb(1, 1, 1) : strong ? teal : ink,
          ),
        );
        x += widths[j];
      });
      y -= h;
    }
    function start(cont: boolean) {
      put(title + (cont ? "   /   suite" : ""), X, y - 19, true, 12, teal);
      y -= 29;
      draw(header, count(header), ink, true);
    }
    rows.forEach((r, index) => {
      const last = index === rows.length - 1,
        strong = last && emphasizeLast;
      const cells = layout(r, false, strong);
      let left = count(cells);
      const reserve = last ? tail : 0;
      const needed = height(left) + reserve + (index === 0 ? heading : 0);
      if (
        y - bottom < needed &&
        (height(left) + reserve <= top - bottom - heading ||
          y - bottom < (index === 0 ? heading : 0) + height(2))
      ) {
        next();
        start(index > 0);
      } else if (index === 0) start(false);
      while (left) {
        const take = Math.min(
          left,
          Math.floor((y - bottom - 2 * pad) / leading),
        );
        if (take <= 0) {
          next();
          start(true);
          continue;
        }
        draw(
          cells.map((c) => c.splice(0, take)),
          take,
          strong ? pale : index % 2 ? rgb(1, 1, 1) : paper,
          false,
          strong,
        );
        left -= take;
      }
    });
    y -= 5;
  }
  async function finish() {
    await Promise.all(images);
    if (mode === "family") {
      if (y - bottom < 55) next();
      box(y - 10, 0.75, teal);
      put("Visa de la caisse", X, y - 26, true, 9, muted);
      put(
        "Signature du responsable",
        X + W - width("Signature du responsable", true),
        y - 26,
        true,
        9,
        muted,
      );
    }
    const pages = doc.getPages();
    pages.forEach((p, i) => {
      page = p;
      box(49, 0.6, muted);
      put(
        mode === "report" ? "El-Imtiyaz    /    Rapports" : "El-Imtiyaz    /    Relevé familial     •     Montants en dinars algériens (DZD)",
        X,
        33,
        false,
        8,
        muted,
      );
      const num = "Page " + (i + 1) + (mode === "report" ? "/" : " / ") + pages.length;
      put(num, X + W - width(num, true, 8), 33, true, 8);
    });
    return saveSchoolPdf(doc, "history");
  }
  return { paragraph, table, finish, teal, muted };
}
