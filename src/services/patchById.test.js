import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../config/api";
import { getUpdatedInstitution, updateInstitution } from "./institutions";
import { updateDirectory } from "./directories";
import { updateUser } from "./users";

// T2 (changelog API v2 2026-12-09): os PATCH passam a levar o id na rota e não no corpo.
describe("services: PATCH com id na rota", () => {
  let originalAdapter;
  let requests;
  let responseData;

  beforeEach(() => {
    requests = [];
    responseData = {};
    originalAdapter = api.defaults.adapter;
    api.defaults.adapter = async (config) => {
      requests.push(config);
      return { data: responseData, status: 200, statusText: "OK", headers: {}, config };
    };
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
  });

  it("updateInstitution pede PATCH /institutions/:id sem institutionId no corpo", async () => {
    await updateInstitution(12, { shortName: "AMA", longName: "Agência" });

    expect(requests[0].method).toBe("patch");
    expect(requests[0].url).toBe("/institutions/12");
    expect(JSON.parse(requests[0].data)).toEqual({ shortName: "AMA", longName: "Agência" });
  });

  it("getUpdatedInstitution lê a instituição devolvida, com ou sem envelope", () => {
    const inst = { id: 12, shortName: "AMA", longName: null };
    expect(getUpdatedInstitution({ data: inst })).toEqual(inst);
    expect(getUpdatedInstitution({ data: { data: inst } })).toEqual(inst);
    expect(getUpdatedInstitution({ data: true })).toBeNull();
    expect(getUpdatedInstitution(undefined)).toBeNull();
  });

  it("updateDirectory pede PATCH /directories/:id sem directoryId no corpo", async () => {
    await updateDirectory("7", { name: "Dir", strategy: "1", isInObservatory: true });

    expect(requests[0].method).toBe("patch");
    expect(requests[0].url).toBe("/directories/7");
    expect(JSON.parse(requests[0].data)).toEqual({ name: "Dir", strategy: "1", isInObservatory: true });
  });

  it("updateUser pede PATCH /users/:id sem id no corpo e só envia ccNumber quando existe", async () => {
    await updateUser(3, { role: "nimda", permission: "viewer" });
    await updateUser(4, { role: "monitor", permission: "editor", ccNumber: "123" });

    expect(requests[0].method).toBe("patch");
    expect(requests[0].url).toBe("/users/3");
    expect(JSON.parse(requests[0].data)).toEqual({ role: "nimda", permission: "viewer" });
    expect(requests[1].url).toBe("/users/4");
    expect(JSON.parse(requests[1].data)).toEqual({ role: "monitor", permission: "editor", ccNumber: "123" });
  });
});
