import { z } from "zod";

export const roadmapTitle = z.string().trim().min(1).max(120);
export const roadmapNote = z.string().trim().max(300);

export const roadmapStepSchema = z.object({
  id: z.uuid(),
  title: roadmapTitle,
  note: roadmapNote,
  done: z.boolean(),
});

export const roadmapSchema = z.object({
  id: z.uuid(),
  revision: z.uuid(),
  title: roadmapTitle,
  goal: roadmapNote,
  steps: z.array(roadmapStepSchema).min(1, "Add at least one step.").max(100),
}).refine(({ steps }) => new Set(steps.map(({ id }) => id)).size === steps.length,
  "Each step needs its own ID.",
);

export const saveRoadmapSchema = z.object({
  action: z.literal("roadmap-save"),
  previous: z.uuid().nullable(),
  roadmap: roadmapSchema,
}).strict().refine((command) => JSON.stringify(command).length <= 20_000,
  "This roadmap is too long. Shorten some notes or split it into two roadmaps.",
);

export type Roadmap = z.infer<typeof roadmapSchema>;
export type RoadmapStep = z.infer<typeof roadmapStepSchema>;
export type SaveRoadmap = z.infer<typeof saveRoadmapSchema>;

export function sameRoadmap(current: Roadmap, incoming: Roadmap) {
  return JSON.stringify(current) === JSON.stringify(incoming);
}

export const roadmapConflict = "This roadmap changed in another tab or device. Close the editor and try again with the latest version.";

export const roadmapPrompt = `Create a roadmap for Little List Planner.

Goal: [What do I want to accomplish?]
Starting point: [What do I already know?]
Number of steps: [e.g. 12–15]

Use this exact Markdown format and return only the roadmap, without a code fence. Use one checkbox per step, in a useful order. Use short, concrete titles. Add an indented Note: line only when a tip, exercise, or link adds something useful. Leave out dates and time estimates.

# Learn low-level design in Java
Goal: Design and explain an interview-sized system in Java.
- [ ] Review interfaces and composition
- [ ] Draw a UML class diagram
  Note: Try modeling a shopping cart.
- [ ] Design a parking lot
`;

export function parseRoadmapPaste(input: string) {
  const result = {
    title: "",
    goal: "",
    steps: [] as Omit<RoadmapStep, "id">[],
    skipped: [] as string[],
  };
  const lines = input.trim().replace(/^\x60{3}[^\n]*\n|\n\x60{3}$/g, "").split(/\r?\n/);
  const structured = lines.some((line) => /^\s*(?:[-*+]\s+)?\[[ xX]\]\s+/.test(line));
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const checkbox = /^(?:[-*+]\s+)?\[([ xX])\]\s+(.+)$/.exec(line);
    const lastStep = result.steps.at(-1);
    if (line.startsWith("# ") && !result.title && !lastStep) {
      result.title = line.slice(2).trim();
    } else if (/^Goal:/i.test(line) && !lastStep && !result.goal) {
      result.goal = line.slice(5).trim();
    } else if (/^Note:/i.test(line) && lastStep && !lastStep.note) {
      lastStep.note = line.slice(5).trim();
    } else if (checkbox) {
      result.steps.push({ title: checkbox[2], note: "", done: checkbox[1] !== " " });
    } else if (!structured) {
      result.steps.push({ title: line.replace(/^(?:[-*+]|\d+[.)])\s+/, ""), note: "", done: false });
    } else {
      result.skipped.push(line);
    }
  }
  return result;
}

export function roadmapProgress({ steps }: Roadmap) {
  const done = steps.filter((step) => step.done).length;
  return {
    done,
    next: steps.find((step) => !step.done),
    percent: Math.floor((done * 100) / steps.length),
  };
}
