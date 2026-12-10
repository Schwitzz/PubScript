import { describe, it, expect } from "vitest";
import {
  isLocalHostname,
  isPrivateOrLocalProviderHost,
  shouldPreferHostProxy,
} from "./host-routing.js";

describe("isLocalHostname", () => {
  it("matches loopback hostnames only", () => {
    expect(isLocalHostname("localhost")).toBe(true);
    expect(isLocalHostname("127.0.0.1")).toBe(true);
    expect(isLocalHostname("::1")).toBe(true);
    expect(isLocalHostname("[::1]")).toBe(true);
    expect(isLocalHostname("")).toBe(true);
    expect(isLocalHostname("write.abkc.xyz")).toBe(false);
    expect(isLocalHostname("10.0.0.5")).toBe(false);
  });
});

describe("isPrivateOrLocalProviderHost", () => {
  it("matches loopback and home-network suffixes", () => {
    expect(isPrivateOrLocalProviderHost("localhost")).toBe(true);
    expect(isPrivateOrLocalProviderHost("::1")).toBe(true);
    expect(isPrivateOrLocalProviderHost("[::1]")).toBe(true);
    expect(isPrivateOrLocalProviderHost("0.0.0.0")).toBe(true);
    expect(isPrivateOrLocalProviderHost("myhost.local")).toBe(true);
    expect(isPrivateOrLocalProviderHost("nas.lan")).toBe(true);
    expect(isPrivateOrLocalProviderHost("router.home.arpa")).toBe(true);
    expect(isPrivateOrLocalProviderHost("svc.internal")).toBe(true);
  });

  it("matches RFC1918, link-local, and CGNAT (Tailscale) ranges", () => {
    expect(isPrivateOrLocalProviderHost("10.0.0.5")).toBe(true);
    expect(isPrivateOrLocalProviderHost("192.168.1.50")).toBe(true);
    expect(isPrivateOrLocalProviderHost("172.16.0.1")).toBe(true);
    expect(isPrivateOrLocalProviderHost("172.31.255.254")).toBe(true);
    expect(isPrivateOrLocalProviderHost("169.254.1.1")).toBe(true);
    expect(isPrivateOrLocalProviderHost("100.64.0.1")).toBe(true); // Tailscale
    expect(isPrivateOrLocalProviderHost("127.0.0.1")).toBe(true);
  });

  it("does not match public hosts or out-of-range private lookalikes", () => {
    expect(isPrivateOrLocalProviderHost("api.openai.com")).toBe(false);
    expect(isPrivateOrLocalProviderHost("write.abkc.xyz")).toBe(false);
    expect(isPrivateOrLocalProviderHost("8.8.8.8")).toBe(false);
    expect(isPrivateOrLocalProviderHost("172.32.0.1")).toBe(false); // outside /12
    expect(isPrivateOrLocalProviderHost("11.0.0.1")).toBe(false); // outside 10/8
    expect(isPrivateOrLocalProviderHost("192.169.1.1")).toBe(false); // outside 192.168/16
  });

  it("matches IPv6 unique-local and link-local addresses", () => {
    expect(isPrivateOrLocalProviderHost("fd00::1")).toBe(true);
    expect(isPrivateOrLocalProviderHost("fc00::1")).toBe(true);
    expect(isPrivateOrLocalProviderHost("fe80::1")).toBe(true);
    expect(isPrivateOrLocalProviderHost("2001:4860:4860::8888")).toBe(false);
  });
});

describe("shouldPreferHostProxy", () => {
  const remote = { pageHost: "write.abkc.xyz", pageProtocol: "https:" };
  const local = { pageHost: "localhost", pageProtocol: "http:" };

  it("keeps the direct path when the page is served from localhost", () => {
    expect(shouldPreferHostProxy("http://localhost:11434/v1", local)).toBe(false);
    expect(shouldPreferHostProxy("http://10.0.0.5:11434/v1", local)).toBe(false);
    expect(shouldPreferHostProxy("https://api.openai.com/v1", local)).toBe(false);
  });

  it("proxies loopback / LAN / Tailscale providers from a remote page", () => {
    expect(shouldPreferHostProxy("http://localhost:11434/v1", remote)).toBe(true);
    expect(shouldPreferHostProxy("http://10.0.0.5:11434/v1", remote)).toBe(true);
    expect(shouldPreferHostProxy("http://192.168.1.50:1234/v1", remote)).toBe(true);
    expect(shouldPreferHostProxy("http://100.64.0.1:11434/v1", remote)).toBe(true);
    expect(shouldPreferHostProxy("https://ollama.local/v1", remote)).toBe(true);
  });

  it("proxies plain-http providers on an https page (mixed content)", () => {
    expect(shouldPreferHostProxy("http://api.example.com/v1", remote)).toBe(true);
  });

  it("keeps public https providers direct from a remote page", () => {
    expect(shouldPreferHostProxy("https://api.openai.com/v1", remote)).toBe(false);
    expect(shouldPreferHostProxy("https://api.anthropic.com/v1", remote)).toBe(false);
  });
});