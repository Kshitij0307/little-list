import { afterEach, expect, it, vi } from "vitest";
import { createPlannerGateway } from "@/features/planner/client/gateway";
import { writePlanner } from "@/features/planner/server/repository";
import { POST } from "@/app/api/planner/route";

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/features/auth/server/session", () => ({
  requireTaskSession: session,
  AuthenticationRequiredError: class extends Error {},
  AuthenticationUnavailableError: class extends Error {},
}));
afterEach(() => {
  vi.restoreAllMocks();
  session.mockReset();
});

const account = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const command = { action: "zone" as const, zone: "UTC" };

it("sends the notebook owner with cloud writes and refuses unbound writes", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 204 }));
  await createPlannerGateway("cloud", account).write(command);
  const options = fetch.mock.calls[0][1]!;
  expect(new Headers(options.headers).get("x-notebook-user")).toBe(account);
  await expect(createPlannerGateway("cloud").write(command)).rejects.toThrow(
    "Refresh",
  );
  expect(fetch).toHaveBeenCalledOnce();
});

it("rejects a changed account before reaching the database", async () => {
  const rpc = vi.fn(async () => ({ error: null }));
  session.mockResolvedValue({ user: { id: other }, client: { rpc } });
  await expect(writePlanner(command, account)).rejects.toThrow(
    "account changed",
  );
  expect(rpc).not.toHaveBeenCalled();
  await writePlanner(command, other);
  expect(rpc).toHaveBeenCalledOnce();
});

it("returns 400 for missing identity and 409 for a switched account", async () => {
  const rpc = vi.fn(async () => ({ error: null }));
  session.mockResolvedValue({ user: { id: other }, client: { rpc } });
  const request = (owner?: string) =>
    new Request("https://notebook.example/api/planner", {
      method: "POST",
      headers: {
        host: "notebook.example",
        origin: "https://notebook.example",
        "content-type": "application/json",
        ...(owner ? { "X-Notebook-User": owner } : {}),
      },
      body: JSON.stringify(command),
    });
  expect((await POST(request())).status).toBe(400);
  expect((await POST(request(account))).status).toBe(409);
  expect(rpc).not.toHaveBeenCalled();
  expect((await POST(request(other))).status).toBe(204);
  expect(rpc).toHaveBeenCalledOnce();
});
