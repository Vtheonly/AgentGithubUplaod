import { serveJob } from "../../shared/background";
import { renderRegister } from "./register";
serveJob(renderRegister);
