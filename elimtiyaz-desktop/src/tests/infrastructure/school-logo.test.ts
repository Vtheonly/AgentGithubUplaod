import { describe, it, expect } from "vitest";
import { PDFDocument, PDFName, PDFDict, PDFRawStream } from "pdf-lib";
import { flowDocument } from "../../infrastructure/receipt-pdf/flow-table";
import { generateAccountStatementPdf } from "../../infrastructure/receipt-pdf/account-statement";
import { readFileSync } from "node:fs";
import { INTRO_LOGO_SRC, SCHOOL_LOGO_SRC } from "../../shared/ui/particle-canvas";

describe("El-Imtiyaz school logo", () => {
  it("keeps the original animation separate from the school emblem", () => {
    expect(INTRO_LOGO_SRC).toBe("./particle-intro.png");
    expect(SCHOOL_LOGO_SRC).toBe("./intro-logo.png");
    const asset = (url: string) => readFileSync("public/" + url.slice(2));
    expect(asset(INTRO_LOGO_SRC)).not.toEqual(asset(SCHOOL_LOGO_SRC));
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
