const SLICE = 28;

function parse(pool: string): { base: number; prefix: number } {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(pool.trim());
  if (!m) throw new Error(`Ungültiger BOX_SUBNET_POOL: ${pool}`);
  const octets = m.slice(1, 5).map(Number);
  const prefix = Number(m[5]);
  if (octets.some((o) => o > 255) || prefix < 8 || prefix > SLICE) throw new Error(`Ungültiger BOX_SUBNET_POOL: ${pool}`);
  const ip = octets.reduce((acc, o) => acc * 256 + o, 0);
  const size = 2 ** (32 - prefix);
  return { base: ip - (ip % size), prefix };
}

function format(ip: number): string {
  return [24, 16, 8, 0].map((s) => Math.floor(ip / 2 ** s) % 256).join(".");
}

export function subnetCount(pool: string): number {
  return 2 ** (SLICE - parse(pool).prefix);
}

export function subnetAt(pool: string, index: number): string {
  const { base } = parse(pool);
  if (index < 0 || index >= subnetCount(pool)) throw new Error("Subnetz Index außerhalb des Pools");
  return `${format(base + index * 2 ** (32 - SLICE))}/${SLICE}`;
}
