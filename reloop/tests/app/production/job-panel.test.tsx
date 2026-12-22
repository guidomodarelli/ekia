import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { createApiClient } from "../../../web/src/app/api/api-client.ts";
import { ApiProvider } from "../../../web/src/app/api/api-context.tsx";
import { createAppQueryClient } from "../../../web/src/app/api/query-client.ts";
import { ClaudeAttentiveProvider } from "../../../web/src/app/components/claude-attentive-dock.tsx";
import { JobPanel } from "../../../web/src/app/routes/production/job-panel.tsx";
import { startFakeReloop, type FakeReloop } from "../fake-reloop.ts";

const JOB_ID = "aa11223344556677";
const REFUSAL = "El texto tiene 2100 caracteres y se admiten hasta 2000: acortá el texto";
const waitingJob = {
  id: JOB_ID,
  revision: 2,
  state: "waiting",
  mode: "auto",
  kind: "freeform",
  request: "Prepará un guion",
  message: "¿Para quién es?",
  resources: [],
  outputs: [],
  messages: [],
  context: { preferences: [] },
};
let server: FakeReloop;

afterEach(async () => {
  cleanup();
  await server?.stop();
});

it("keeps a pasted answer whole and says why Reloop did not take it", async () => {
  server = await startFakeReloop({
    [`GET /api/production/jobs/${JOB_ID}`]: { status: 200, body: waitingJob },
    [`PATCH /api/production/jobs/${JOB_ID}`]: { status: 400, body: { error: REFUSAL } },
  });
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <ApiProvider client={createApiClient({ baseUrl: server.baseUrl })}>
        <ClaudeAttentiveProvider>
          <JobPanel id={JOB_ID} />
        </ClaudeAttentiveProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const answer = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Tu respuesta" });
  await user.click(answer);
  await user.paste("r".repeat(2100));
  expect(
    answer.value.length,
    "ERROR: la caja cortó la respuesta pegada. POR QUÉ: la persona pierde texto sin enterarse. CÓMO: job-panel.tsx no lleva maxLength.",
  ).toBe(2100);
  await user.click(screen.getByRole("button", { name: "Responder y seguir" }));
  expect((await screen.findByRole("alert")).textContent).toContain(REFUSAL);
  expect(answer.value).toHaveLength(2100);
});
