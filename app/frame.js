'use strict';
// Endpoint frame untuk panel "Watch Vee screen" (tab Frame).
// Mengambil screenshot desktop VPS :77 sehingga sama sesinya dengan link Selkies.
const http = require('http');
const { execFile } = require('child_process');

const PORT = Number(process.env.PORT || 6095);
const env = {
  ...process.env,
  DISPLAY: ':77',
  XAUTHORITY: process.env.XAUTHORITY || '/data/home/.vee-desktop-xauth',
  HOME: '/data/home',
};

const fs = require('fs');
const OUT = '/tmp/vee-panel-frame.png';

function shot() {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/scrot', ['-o', '--silent', OUT], { env, timeout: 20000 }, (err) => {
      if (err) return reject(err);
      fs.readFile(OUT, (e, buf) => (e || !buf || buf.length < 100 ? reject(e || new Error('empty')) : resolve(buf)));
    });
  });
}

http.createServer(async (req, res) => {
  try {
    const png = await shot();
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': png.length,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Vee-Backend': 'vps',
    });
    res.end(png);
  } catch {
    res.writeHead(503, { 'Cache-Control': 'no-store' });
    res.end();
  }
}).listen(PORT, '127.0.0.1', () => console.log('vee frame on ' + PORT));