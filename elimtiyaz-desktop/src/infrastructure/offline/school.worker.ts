import { serveJob } from "../../shared/background";
import { packSchool, exportSchool, importSchool, type Access } from "./school-codec";
import type { SchoolDatabase } from "./school-database";
type Job = { access: Access } & ({ file: string } | { data: SchoolDatabase; snapshot?: boolean });
serveJob((job: Job) => "file" in job ? importSchool(job.file, job.access) :
  job.snapshot ? packSchool(job.data, job.access) : exportSchool(job.data, job.access));
