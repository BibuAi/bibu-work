import { describe, expect, it } from "vitest";
import {
  forceLabelFilter,
  parseRoute,
  pullAllowed,
  validateConnect,
  validateContainerCreate,
  validateExecCreate,
  validateNetworkCreate,
  type GuardConfig,
} from "../src/guard/policy";
import { subnetAt, subnetCount } from "../src/subnets";

const cfg: GuardConfig = {
  runnerId: "r1",
  images: ["bibuwork-box:latest"],
  dataVolume: "bibu-data",
  mountMode: "volume",
  hostDataDir: "/srv/bibu",
  boxUser: "1000:1000",
  networkPrefix: "bibu-net-",
};

function box(over: Record<string, unknown> = {}, hc: Record<string, unknown> = {}) {
  return {
    Image: "bibuwork-box:latest",
    Cmd: ["sleep", "infinity"],
    User: "1000:1000",
    Labels: { "bibu.runner": "r1", "bibu.thread": "t1" },
    Env: ["HOME=/home/node"],
    HostConfig: {
      Mounts: [{ Type: "volume", Source: "bibu-data", Target: "/workspace", ReadOnly: false, VolumeOptions: { Subpath: "users/u1/threads/t1" } }],
      Memory: 1024,
      NanoCpus: 1e9,
      PidsLimit: 512,
      NetworkMode: "bibu-net-t1-x",
      SecurityOpt: ["no-new-privileges"],
      CapDrop: ["ALL"],
      Privileged: false,
      Init: true,
      ...hc,
    },
    ...over,
  };
}

const reason = (v: ReturnType<typeof validateContainerCreate>) => (v.allow ? "ok" : v.reason);

describe("Docker Wächter Routen", () => {
  it("lässt nur bekannte Endpunkte zu", () => {
    expect(parseRoute("GET", "/v1.47/containers/json")).toEqual({ kind: "containers.list" });
    expect(parseRoute("POST", "/containers/abc/exec")).toEqual({ kind: "container", id: "abc", op: "exec" });
    expect(parseRoute("POST", "/build")).toBeNull();
    expect(parseRoute("POST", "/containers/abc/attach")).toBeNull();
    expect(parseRoute("GET", "/containers/abc/archive")).toBeNull();
    expect(parseRoute("PUT", "/containers/abc/archive")).toBeNull();
    expect(parseRoute("POST", "/volumes/create")).toBeNull();
    expect(parseRoute("POST", "/swarm/init")).toBeNull();
    expect(parseRoute("GET", "/containers/../json")).toBeNull();
    expect(parseRoute("POST", "/plugins/pull")).toBeNull();
  });
});

describe("Box Erstellung", () => {
  it("akzeptiert eine korrekt gehärtete Box", () => {
    expect(reason(validateContainerCreate(box(), cfg))).toBe("ok");
    expect(reason(validateContainerCreate(box({}, { NetworkMode: "none" }), cfg))).toBe("ok");
  });

  it("verbietet privilegierte und erweiterte Rechte", () => {
    expect(reason(validateContainerCreate(box({}, { Privileged: true }), cfg))).toMatch(/Privilegiert/);
    expect(reason(validateContainerCreate(box({}, { CapAdd: ["SYS_ADMIN"] }), cfg))).toMatch(/CapAdd/);
    expect(reason(validateContainerCreate(box({}, { CapDrop: [] }), cfg))).toMatch(/CapDrop/);
    expect(reason(validateContainerCreate(box({}, { SecurityOpt: [] }), cfg))).toMatch(/no-new-privileges/);
    expect(reason(validateContainerCreate(box({}, { SecurityOpt: ["no-new-privileges", "seccomp=unconfined"] }), cfg))).toMatch(/SecurityOpt/);
    expect(reason(validateContainerCreate(box({ User: "root" }), cfg))).toMatch(/1000:1000/);
    expect(reason(validateContainerCreate(box({ User: undefined }), cfg))).toMatch(/1000:1000/);
  });

  it("verbietet Host Zugriffe", () => {
    expect(reason(validateContainerCreate(box({}, { NetworkMode: "host" }), cfg))).toMatch(/Netz/);
    expect(reason(validateContainerCreate(box({}, { NetworkMode: "bridge" }), cfg))).toMatch(/Netz/);
    expect(reason(validateContainerCreate(box({}, { NetworkMode: "container:postgres" }), cfg))).toMatch(/Netz/);
    expect(reason(validateContainerCreate(box({}, { PidMode: "host" }), cfg))).toMatch(/nicht erlaubt/);
    expect(reason(validateContainerCreate(box({}, { Binds: ["/var/run/docker.sock:/var/run/docker.sock"] }), cfg))).toMatch(/nicht erlaubt/);
    expect(reason(validateContainerCreate(box({}, { Devices: [{ PathOnHost: "/dev/sda" }] }), cfg))).toMatch(/nicht erlaubt/);
    expect(reason(validateContainerCreate(box({}, { PortBindings: { "80/tcp": [{ HostPort: "80" }] } }), cfg))).toMatch(/nicht erlaubt/);
    expect(reason(validateContainerCreate(box({}, { MaskedPaths: [] }), cfg))).toMatch(/nicht erlaubt/);
    expect(reason(validateContainerCreate(box({}, { Memory: 0 }), cfg))).toMatch(/Memory/);
    expect(reason(validateContainerCreate(box({}, { PidsLimit: undefined }), cfg))).toMatch(/PidsLimit/);
    expect(reason(validateContainerCreate(box({ Entrypoint: ["sh"] }), cfg))).toMatch(/nicht erlaubt/);
  });

  it("erlaubt nur das eigene Projektverzeichnis als Mount", () => {
    const m = (x: Record<string, unknown>) => box({}, { Mounts: [x] });
    expect(reason(validateContainerCreate(m({ Type: "bind", Source: "/", Target: "/workspace" }), cfg))).toMatch(/Volume/);
    expect(reason(validateContainerCreate(m({ Type: "volume", Source: "postgres-data", Target: "/workspace", VolumeOptions: { Subpath: "users/u1" } }), cfg))).toMatch(/Volume nicht erlaubt/);
    expect(reason(validateContainerCreate(m({ Type: "volume", Source: "bibu-data", Target: "/workspace", VolumeOptions: { Subpath: "users/../secrets" } }), cfg))).toMatch(/Subpath/);
    expect(reason(validateContainerCreate(m({ Type: "volume", Source: "bibu-data", Target: "/workspace", VolumeOptions: { Subpath: "secrets" } }), cfg))).toMatch(/Subpath/);
    expect(reason(validateContainerCreate(m({ Type: "volume", Source: "bibu-data", Target: "/workspace" }), cfg))).toMatch(/Subpath/);
    expect(reason(validateContainerCreate(box({}, { Mounts: [] }), cfg))).toMatch(/Projektverzeichnis/);
    const plugin = { Type: "volume", Source: "bibu-data", Target: "/plugins/x", VolumeOptions: { Subpath: "users/u1/plugins/x" } };
    const ws = { Type: "volume", Source: "bibu-data", Target: "/workspace", VolumeOptions: { Subpath: "users/u1/threads/t1" } };
    expect(reason(validateContainerCreate(box({}, { Mounts: [ws, plugin] }), cfg))).toMatch(/schreibgeschützt/);
    expect(reason(validateContainerCreate(box({}, { Mounts: [ws, { Type: "volume", Source: "bibu-data", Target: "/etc", VolumeOptions: { Subpath: "users/u1" } }] }), cfg))).toMatch(/Ziel/);
    expect(reason(validateContainerCreate(box({}, { Mounts: [ws, ws] }), cfg))).toMatch(/Genau ein Mount/);
    expect(reason(validateContainerCreate(box({}, { Mounts: [ws, { ...plugin, ReadOnly: true }] }), cfg))).toBe("ok");
    const bind = { ...cfg, mountMode: "bind" as const };
    expect(reason(validateContainerCreate(m({ Type: "bind", Source: "/srv/bibu/users/u1/threads/t1", Target: "/workspace" }), bind))).toBe("ok");
    expect(reason(validateContainerCreate(m({ Type: "bind", Source: "/srv/bibu/users/../../etc", Target: "/workspace" }), bind))).toMatch(/Bind Quelle/);
    expect(reason(validateContainerCreate(m({ Type: "bind", Source: "/var/run/docker.sock", Target: "/workspace" }), bind))).toMatch(/Bind Quelle/);
  });

  it("verlangt eigenes Image und Labels", () => {
    expect(reason(validateContainerCreate(box({ Image: "alpine" }), cfg))).toMatch(/Image/);
    expect(reason(validateContainerCreate(box({ Labels: { "bibu.runner": "r2", "bibu.thread": "t1" } }), cfg))).toMatch(/Labels/);
    expect(reason(validateContainerCreate(box({ Labels: { "bibu.runner": "r1" } }), cfg))).toMatch(/Labels/);
  });
});

describe("Exec, Netze und Verbindungen", () => {
  it("Exec nur ohne Privilegien und nicht als root", () => {
    expect(validateExecCreate({ Cmd: ["ls"] }, cfg).allow).toBe(true);
    expect(validateExecCreate({ Cmd: ["ls"], Privileged: true }, cfg).allow).toBe(false);
    expect(validateExecCreate({ Cmd: ["ls"], User: "root" }, cfg).allow).toBe(false);
    expect(validateExecCreate({ Cmd: ["ls"], User: "0" }, cfg).allow).toBe(false);
    expect(validateExecCreate({ Cmd: ["ls"], DetachKeys: "x" }, cfg).allow).toBe(false);
  });

  it("Box Netze sind intern und gehören dem Runner", () => {
    const ok = { Name: "bibu-net-abc-1", Internal: true, Driver: "bridge", Labels: { "bibu.runner": "r1" }, IPAM: { Config: [{ Subnet: "10.213.0.16/28" }] } };
    expect(validateNetworkCreate(ok, cfg).allow).toBe(true);
    expect(validateNetworkCreate({ ...ok, Internal: false }, cfg).allow).toBe(false);
    expect(validateNetworkCreate({ ...ok, Name: "core-net" }, cfg).allow).toBe(false);
    expect(validateNetworkCreate({ ...ok, Driver: "macvlan" }, cfg).allow).toBe(false);
    expect(validateNetworkCreate({ ...ok, Options: { parent: "eth0" } }, cfg).allow).toBe(false);
    expect(validateNetworkCreate({ ...ok, Labels: {} }, cfg).allow).toBe(false);
  });

  it("verbindet nur Boxen und den Egress Proxy", () => {
    expect(validateConnect({ aliases: ["egress"] }, { "bibu.runner": "r1", "bibu.egress": "list" }, cfg).allow).toBe(true);
    expect(validateConnect({ aliases: [] }, { "bibu.runner": "r1", "bibu.thread": "t" }, cfg).allow).toBe(true);
    expect(validateConnect({ aliases: ["core"] }, { "bibu.runner": "r1", "bibu.egress": "list" }, cfg).allow).toBe(false);
    expect(validateConnect({ aliases: [] }, { "com.docker.compose.service": "postgres" }, cfg).allow).toBe(false);
    expect(validateConnect({ aliases: [] }, { "bibu.runner": "r2", "bibu.thread": "t" }, cfg).allow).toBe(false);
  });

  it("Listen sehen nur Container dieses Runners", () => {
    const q = forceLabelFilter(new URLSearchParams({ all: "true", filters: JSON.stringify({ label: ["bibu.runner=r2", "bibu.thread=t"] }) }), cfg);
    expect(JSON.parse(q.get("filters") ?? "{}")).toEqual({ label: ["bibu.thread=t", "bibu.runner=r1"] });
    expect(JSON.parse(forceLabelFilter(new URLSearchParams(), cfg).get("filters") ?? "{}")).toEqual({ label: ["bibu.runner=r1"] });
  });

  it("Pull nur für das Box Image", () => {
    expect(pullAllowed(new URLSearchParams({ fromImage: "bibuwork-box", tag: "latest" }), cfg)).toBe(true);
    expect(pullAllowed(new URLSearchParams({ fromImage: "alpine", tag: "latest" }), cfg)).toBe(false);
  });

  it("teilt den Pool in /28 Netze", () => {
    expect(subnetCount("10.213.0.0/16")).toBe(4096);
    expect(subnetAt("10.213.0.0/16", 0)).toBe("10.213.0.0/28");
    expect(subnetAt("10.213.0.0/16", 17)).toBe("10.213.1.16/28");
  });
});
