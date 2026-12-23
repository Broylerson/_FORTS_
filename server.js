const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');
const { Server, Room } = require('colyseus');
const { WebSocketTransport } = require('@colyseus/ws-transport');

const PORT = Number(process.env.PORT) || 2567;
const activeCodes = new Set();

function generateRoomCode() {
  for (let i = 0; i < 50; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!activeCodes.has(code)) {
      activeCodes.add(code);
      return code;
    }
  }
  const fallback = String(Math.floor(10000 + Math.random() * 90000));
  activeCodes.add(fallback);
  return fallback;
}

class FortsRoom extends Room {
  onCreate() {
    this.maxClients = 2;
    this.roomId = generateRoomCode();
    this.hostSessionId = null;

    this.onMessage('msg', (client, payload) => {
      this.broadcast('msg', payload, { except: client });
    });

    console.log(`[Colyseus] Комната ${this.roomId} создана`);
  }

  onJoin(client) {
    if (!this.hostSessionId) {
      this.hostSessionId = client.sessionId;
      client.send('role', { role: 'host', playerId: 1, roomId: this.roomId });
      console.log(`[Colyseus] Комната ${this.roomId}: подключился ХОСТ (${client.sessionId})`);
    } else {
      client.send('role', { role: 'guest', playerId: 2, roomId: this.roomId });
      console.log(`[Colyseus] Комната ${this.roomId}: подключился ГОСТЬ (${client.sessionId})`);
      this.broadcast('peer_ready', { roomId: this.roomId });
    }
  }

  onLeave(client) {
    console.log(`[Colyseus] Комната ${this.roomId}: вышел игрок (${client.sessionId})`);
    this.broadcast('peer_left', { sessionId: client.sessionId }, { except: client });
    if (client.sessionId === this.hostSessionId) {
      this.disconnect();
    }
  }

  onDispose() {
    activeCodes.delete(this.roomId);
    console.log(`[Colyseus] Комната ${this.roomId} закрыта`);
  }
}

const app = express();

// CORS для подключения как с этого сервера, так и из локального файла
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json());

// Проверка доступности сервера из интерфейса игры
app.get('/health', (req, res) => {
  res.json({ status: 'ok', rooms: activeCodes.size });
});

// Раздаём клиентский SDK Colyseus прямо из node_modules (без внешних CDN!)
app.get('/colyseus.js', (req, res) => {
  const candidates = [
    path.join(__dirname, 'node_modules', 'colyseus.js', 'dist', 'colyseus.js'),
    path.join(__dirname, 'node_modules', '@colyseus', 'sdk', 'dist', 'colyseus.js')
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      return res.sendFile(file);
    }
  }
  res.status(404).send('// colyseus.js not found — run npm install');
});

// Раздаём саму игру (public/index.html)
app.use(express.static(path.join(__dirname, 'public')));

const httpServer = http.createServer(app);

const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
    pingInterval: 5000,
    pingMaxRetries: 4,
    maxPayload: 1024 * 1024 // 1 MB для снимков состояния
  })
});

gameServer.define('forts', FortsRoom);

gameServer.listen(PORT, '0.0.0.0').then(() => {
  console.log('====================================================');
  console.log(`  ФОРТЫ (Colyseus) запущены на порту ${PORT}`);
  console.log(`  Откройте в браузере: http://localhost:${PORT}`);
  console.log('====================================================');
});
