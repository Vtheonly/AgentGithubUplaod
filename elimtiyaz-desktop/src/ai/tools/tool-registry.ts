/** Each tool name has one owner. The same registration drives dispatch and model discovery. */
import type { Repositories } from "../../app/providers/repository-provider";
import type { ToolDefinition, ActionProposal } from "../agent-types";
import { timetableCommands } from "./timetable-tools";
import { dashboardSchemas, FOCUSED_TOOLS, executeFocusedTool } from "./focused-tools";
import {
  CORE_TOOLS_DEFINITIONS,
  executeCoreTool,
} from "./system-tools";
import {
  ANALYSIS_TOOLS_DEFINITIONS,
  executeAnalysisTool,
} from "./analysis-tools";
import {
  VISUALIZATION_TOOLS_DEFINITIONS,
  executeVisualizationTool,
} from "./visualization-tools";
import {
  DOCUMENT_TOOLS_DEFINITIONS,
  executeDocumentTool,
} from "./document-tools";
import {
  WORKFLOW_TOOLS_DEFINITIONS,
  executeWorkflowTool,
} from "./workflow-tools";

type Executor = (
  name: string,
  args: Record<string, unknown>,
  repos: Repositories,
  onActionProposed?: (action: ActionProposal) => void,
) => Promise<string>;

const owners = new Map<string, Executor>();
export const SYSTEM_TOOLS_DEFINITIONS: ToolDefinition[] = [];

function register(definitions: ToolDefinition[], execute: Executor, expose = true) {
  for (const definition of definitions) {
    const name = definition.function.name;
    if (owners.has(name)) throw new Error(`Duplicate AI tool: ${name}`);
    owners.set(name, execute);
    if (expose) SYSTEM_TOOLS_DEFINITIONS.push(definition);
  }
}

register(CORE_TOOLS_DEFINITIONS, executeCoreTool);
register(ANALYSIS_TOOLS_DEFINITIONS, executeAnalysisTool);
register(VISUALIZATION_TOOLS_DEFINITIONS, executeVisualizationTool);
register(DOCUMENT_TOOLS_DEFINITIONS, executeDocumentTool);
register(WORKFLOW_TOOLS_DEFINITIONS, executeWorkflowTool);
register(dashboardSchemas, executeFocusedTool);
// Dashboard shortcuts are local. Their two enum schemas conserve the proxy tool budget.
for (const tool of FOCUSED_TOOLS) {
  register([tool], executeFocusedTool, Object.hasOwn(timetableCommands, tool.function.name));
}

export async function executeSystemTool(
  name: string,
  args: Record<string, unknown>,
  repos: Repositories,
  onActionProposed?: (action: ActionProposal) => void,
): Promise<string> {
  const execute = owners.get(name);
  if (!execute) return JSON.stringify({ error: `Outil inconnu : ${name}` });
  return execute(name, args, repos, onActionProposed);
}
