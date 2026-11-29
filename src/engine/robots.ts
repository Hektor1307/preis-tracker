// Minimaler, standardkonformer robots.txt-Parser (RFC 9309): längste passende Regel gewinnt, Allow bei Gleichstand.

export interface RobotsGroup { agents: string[]; rules: { allow: boolean; path: string }[] }
export interface RobotsRules { groups: RobotsGroup[] }

export function parseRobots(txt: string): RobotsRules {
  const groups: RobotsGroup[] = [];
  let cur: RobotsGroup | null = null;
  let lastWasAgent = false;
  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if (key === 'allow' || key === 'disallow') {
      lastWasAgent = false;
      if (!cur) continue;
      if (key === 'disallow' && val === '') continue;
      cur.rules.push({ allow: key === 'allow', path: val });
    } else {
      lastWasAgent = false;
    }
  }
  return { groups };
}

function patternToRegex(p: string): RegExp {
  const anchored = p.endsWith('$');
  const body = (anchored ? p.slice(0, -1) : p).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

export function isAllowedByRobots(rules: RobotsRules, agent: string, path: string): boolean {
  const a = agent.toLowerCase();
  let group = rules.groups.filter((g) => g.agents.some((x) => x !== '*' && a.includes(x)));
  if (group.length === 0) group = rules.groups.filter((g) => g.agents.includes('*'));
  if (group.length === 0) return true;
  let best: { allow: boolean; len: number } | null = null;
  for (const g of group) {
    for (const r of g.rules) {
      if (patternToRegex(r.path).test(path)) {
        const len = r.path.length;
        if (!best || len > best.len || (len === best.len && r.allow)) best = { allow: r.allow, len };
      }
    }
  }
  return best ? best.allow : true;
}
