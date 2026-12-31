import { serveJob } from "../../../../shared/background";
import ExcelJS from "exceljs";
serveJob(async (bytes: Uint8Array) => {
  let model: ExcelJS.WorkbookModel | undefined;
  const book = new ExcelJS.Workbook();
  // Capture the same reconciled model xlsx.load normally hands to Workbook.model.
  Object.defineProperty(book, "model", { set: value => { model = value; } });
  await book.xlsx.load(bytes.buffer as ArrayBuffer);
  return model ?? null;
});
