import { serveJob } from "../../shared/background";
import { exportSchool, importSchool, type Access } from "./school-codec";
import type { SchoolDatabase } from "./school-database";
type Job = { access: Access } & ({ file: string } | { data: SchoolDatabase });
serveJob((job: Job) => "file" in job ? importSchool(job.file, job.access) : exportSchool(job.data, job.access));
