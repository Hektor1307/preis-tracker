import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { killProfileChrome } from '../src/engine/browser';
import { BodyTimeout, readLimited } from '../src/engine/http';

describe('Mac-Agent robust', () => {
  it('beendet nur Prozesse mit genau diesem Profilordner', async () => {
    const dir = '/tmp/pt test/chrome-profil';
    const a = spawn('/bin/sh', ['-c', 'sleep 30', `--user-data-dir=${dir}`], { stdio: 'ignore' });
    const b = spawn('/bin/sh', ['-c', 'sleep 30', `--user-data-dir=${dir}-anders`], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 200));
    expect(killProfileChrome(dir)).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    expect(a.exitCode !== null || a.signalCode !== null).toBe(true);
    expect(b.exitCode === null && b.signalCode === null).toBe(true);
    b.kill();
  });

  it('bricht ab, wenn ein Shop die Seite nicht zu Ende überträgt', async () => {
    const srv = createServer((req, res) => {
      if (req.url === '/robots.txt') { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.write('<html><head><title>x</title>'); // ... und dann nichts mehr
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as { port: number }).port;
    const t0 = Date.now();
    const res = await fetch(`http://127.0.0.1:${port}/p`);
    await expect(readLimited(res, 1500)).rejects.toBeInstanceOf(BodyTimeout);
    expect(Date.now() - t0).toBeLessThan(4000);
    srv.closeAllConnections(); srv.close();
  }, 15000);
});
