import { describe, it, expect } from "vitest";
import { PDFDocument, PDFName, PDFDict, PDFRawStream } from "pdf-lib";
import { flowDocument } from "../../infrastructure/receipt-pdf/flow-table";
import { generateAccountStatementPdf } from "../../infrastructure/receipt-pdf/account-statement";
import { samplePixels } from "../../shared/particle-engine/pipeline/sampler";
import { createParticle } from "../../shared/particle-engine/physics/particle";
import { SCHOOL_LOGO_SRC } from "../../shared/ui/particle-canvas";

describe("El-Imtiyaz school logo", () => {
  it("uses the packaged school emblem", () => {
    expect(SCHOOL_LOGO_SRC).toBe("./school-mark.svg");
  });

  it("keeps the orange and blue particles and skips the transparent background", () => {
    const pixels = new Uint8Array([255, 150, 0, 255, 0, 0, 0, 0, 0, 120, 230, 255]);
    const { points } = samplePixels(pixels, 3, 1, { density: 1, alphaMask: true });
    expect(points.map(({ x, y, color }, i) =>
      createParticle(i, x, y, undefined, undefined, color).baseColor
    )).toEqual([[255, 150, 0], [0, 120, 230]]);
  });

  it("shares one logo on every page of both PDF layouts", async () => {
    const flow = await flowDocument("29/12/2026");
    flow.table("Historique", [{title:"Échéance"}], Array.from({length:84},(_,i)=>[String(i)]));
    const history = await flow.finish();
    const classic = await generateAccountStatementPdf([], {
      firstName:"Inès", lastName:"Exemple", displayName:"Inès Exemple",
      code:"DEMO", phone:"", email:""
    });
    for (const bytes of [history, classic]) {
      const doc = await PDFDocument.load(bytes);
      if (bytes === history) expect(doc.getPageCount()).toBeGreaterThan(1);
      const refs = new Set<string>();
      for (const page of doc.getPages()) {
        const resources = page.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
        const images = resources.entries().filter(([,ref])=>{
          const obj = doc.context.lookup(ref);
          return obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image");
        });
        expect(images).toHaveLength(1);
        refs.add(images[0][1].toString());
      }
      expect(refs.size).toBe(1);
    }
  });
});
