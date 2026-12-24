const MIB: Record<string, number> = { B: 1 / 1024 ** 2, KiB: 1 / 1024, MiB: 1, GiB: 1024 };

function toMib(line: string): { name: string; mib: number } {
  const [name = '', usage = ''] = line.split('\t');
  const [, value, unit] = /^([\d.]+)(B|KiB|MiB|GiB) /.exec(usage) ?? [];
  if (!value || !unit) throw new Error(`Cannot read the memory of ${name}`);
  return { name, mib: Number(value) * (MIB[unit] as number) };
}

/** Turns the lines "name<tab>used / limit" of docker stats into a markdown table with the total. */
export function memoryReport(stats: string): string {
  const containers = stats.split('\n').filter(Boolean).map(toMib);
  if (containers.length === 0) throw new Error('No container is running');
  const total = containers.reduce((sum, container) => sum + container.mib, 0);
  const rows = containers.sort((a, b) => b.mib - a.mib).map(({ name, mib }) => `| ${name} | ${Math.round(mib)} |`);
  return ['| Container | MiB |', '| --- | --- |', ...rows, `| **${containers.length} containers** | **${Math.round(total)}** |`, ''].join('\n');
}
