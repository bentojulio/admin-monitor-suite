import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../config/api";
import { createTeam, getCreatedTeamId, renameTeam, updateTeamMembers, updateTeamWebsites } from "./teams";

// T3 (changelog API v2 2026-12-09): criar equipa só com { teamName }; renomear com PATCH /teams/:id.
describe("services/teams", () => {
  let originalAdapter;
  let requests;

  beforeEach(() => {
    requests = [];
    originalAdapter = api.defaults.adapter;
    api.defaults.adapter = async (config) => {
      requests.push(config);
      return { data: { id: 5 }, status: 201, statusText: "Created", headers: {}, config };
    };
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it("cria a equipa com POST /teams e só { teamName } no corpo", async () => {
    const response = await createTeam("Equipa A");

    expect(requests[0].method).toBe("post");
    expect(requests[0].url).toBe("/teams");
    expect(JSON.parse(requests[0].data)).toEqual({ teamName: "Equipa A" });
    expect(getCreatedTeamId(response)).toBe(5);
    expect(getCreatedTeamId({ data: { data: { id: 8 } } })).toBe(8);
  });

  it("muda o nome com PATCH /teams/:id { teamName }", async () => {
    await renameTeam(5, "Equipa B");

    expect(requests[0].method).toBe("patch");
    expect(requests[0].url).toBe("/teams/5");
    expect(JSON.parse(requests[0].data)).toEqual({ teamName: "Equipa B" });
  });

  it("associa sítios web e membros com PATCH { add, remove }", async () => {
    await updateTeamWebsites(5, { add: [1], remove: [2] });
    await updateTeamMembers(5, { add: [3] });

    expect(requests[0].url).toBe("/teams/5/websites");
    expect(JSON.parse(requests[0].data)).toEqual({ add: [1], remove: [2] });
    expect(requests[1].url).toBe("/teams/5/members");
    expect(JSON.parse(requests[1].data)).toEqual({ add: [3], remove: [] });
  });
});
