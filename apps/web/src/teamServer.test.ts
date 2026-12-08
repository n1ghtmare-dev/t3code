import { describe, expect, it } from "vite-plus/test";

import { parseTeamServerLink } from "./teamServer";

describe("parseTeamServerLink", () => {
  it("reads the server origin and the token", () => {
    expect(parseTeamServerLink(" https://bsql.example.com/#t3token=abc.def ")).toEqual({
      httpBaseUrl: "https://bsql.example.com",
      token: "abc.def",
    });
  });

  it("keeps a port and plain HTTP for a local network address", () => {
    expect(parseTeamServerLink("http://192.168.1.10:3773#t3token=xyz")).toEqual({
      httpBaseUrl: "http://192.168.1.10:3773",
      token: "xyz",
    });
  });

  it("rejects a link without a token or with another scheme", () => {
    expect(parseTeamServerLink("https://bsql.example.com/")).toBeNull();
    expect(parseTeamServerLink("https://bsql.example.com/#t3token=")).toBeNull();
    expect(parseTeamServerLink("ftp://bsql.example.com/#t3token=abc")).toBeNull();
    expect(parseTeamServerLink("not a link")).toBeNull();
    expect(parseTeamServerLink(null)).toBeNull();
  });
});
