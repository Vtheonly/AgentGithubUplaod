import { serveJob } from "../../shared/background";
import { writeWorkbook } from "./xlsx-writer";

serveJob(writeWorkbook);
