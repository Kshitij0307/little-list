import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkMutationOrigin,
  errorResponse,
  readJson,
} from "@/features/tasks/server/http";
import { dateOnly } from "@/features/tasks/domain/task";
import { planCommandSchema } from "@/features/planner/domain/plan";
import {
  readPlanner,
  writePlanner,
} from "@/features/planner/server/repository";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const date = dateOnly.nullable().parse(params.get("date"));
    const taskId = z.uuid().nullable().parse(params.get("task"));
    const span = z
      .enum(["day", "week", "month"])
      .parse(
        params.get("span") ?? (params.get("week") === "1" ? "week" : "day"),
      );
    return NextResponse.json(
      await readPlanner(date, taskId ?? undefined, span, params.get("roadmaps") === "1"),
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const blocked = checkMutationOrigin(request);
  if (blocked) return blocked;
  try {
    const expectedUserId = z
      .uuid()
      .safeParse(request.headers.get("x-notebook-user"));
    if (!expectedUserId.success)
      throw new TypeError("Refresh your notebook before saving.");
    await writePlanner(
      planCommandSchema.parse(await readJson(request)),
      expectedUserId.data,
    );
    return new Response(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
