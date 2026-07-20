const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3001;
const LOBBY_COUNT = 4;

// Servir ficheiros estáticos
const server = http.createServer((req, res) => {
    let filePath = req.url === '/' ? '/index.html' : req.url;
    filePath = path.join(__dirname, filePath);

    const ext = path.extname(filePath);
    const mimeTypes = {
        '.html': 'text/html',
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.mp3': 'audio/mpeg',
        '.json': 'application/json'
    };

    // Endpoint /history para carregar histórico antes do WebSocket
    if (req.url === '/history') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(tournamentHistory));
        return;
    }

    // Endpoint /lobby-counts para ver ocupação sem conectar WebSocket
    if (req.url === '/lobby-counts') {
        const counts = lobbies.map((l, i) => ({
            lobby: i + 1,
            count: l.players.size + l.bots.size
        }));
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache'
        });
        res.end(JSON.stringify(counts));
        return;
    }

    const contentType = mimeTypes[ext] || 'text/plain';

    fs.readFile(filePath, (err, content) => {
        if (err) {
            res.writeHead(404);
            res.end('Ficheiro não encontrado');
            return;
        }
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(content);
    });
});

// WebSocket Server oficial
const wss = new WebSocket.Server({ server });

// ========== CONSTANTES GLOBAIS ==========

const COLORS = [
    '#00ff88', '#ff6b6b', '#ffd93d', '#c084fc',
    '#00d4ff', '#ff9f43', '#ff9ff3', '#54a0ff'
];

const DEFAULT_NAMES = [
    'Verde', 'Vermelho', 'Amarelo', 'Roxo',
    'Ciano', 'Laranja', 'Rosa', 'Azul'
];

const BOT_NAMES = [
    '🤖 Byte', '🤖 Circuit', '🤖 Pixel', '🤖 Neo',
    '🤖 Volt', '🤖 Chip', '🤖 Spark', '🤖 Zero'
];

// Histórico de torneios (máx 20) — global, partilhado entre lobbies
let tournamentHistory = [];
let historyIdCounter = 1;

// Carregar histórico do ficheiro (se existir)
try {
    const histData = fs.readFileSync(path.join(__dirname, 'history.json'), 'utf8');
    tournamentHistory = JSON.parse(histData);
    if (tournamentHistory.length > 0) {
        historyIdCounter = tournamentHistory[0].id + 1;
    }
} catch(e) { /* ficheiro ainda não existe — primeira execução */ }

// ========== MAPAS (obstáculos) ==========
const W = 75, H = 35;

function wall(x, y) { return { x, y }; }
function isWall(map, x, y) { return map.some(w => w.x === x && w.y === y); }

const MAPS = [
    {
        name: '⚔️ Arena',
        walls: (() => {
            const w = [];
            for (let x = 20; x <= 54; x++) { w.push(wall(x, 8)); w.push(wall(x, 26)); }
            for (let y = 9; y <= 25; y++) { w.push(wall(20, y)); w.push(wall(54, y)); }
            [wall(20,14), wall(20,15), wall(20,16), wall(20,17)].forEach(p => { const i = w.findIndex(w => w.x === p.x && w.y === p.y); if(i>=0) w.splice(i,1); });
            [wall(54,14), wall(54,15), wall(54,16), wall(54,17)].forEach(p => { const i = w.findIndex(w => w.x === p.x && w.y === p.y); if(i>=0) w.splice(i,1); });
            [wall(30,8), wall(31,8), wall(32,8), wall(33,8)].forEach(p => { const i = w.findIndex(w => w.x === p.x && w.y === p.y); if(i>=0) w.splice(i,1); });
            [wall(30,26), wall(31,26), wall(32,26), wall(33,26)].forEach(p => { const i = w.findIndex(w => w.x === p.x && w.y === p.y); if(i>=0) w.splice(i,1); });
            return w;
        })()
    },
    {
        name: '✝️ Cruz',
        walls: (() => {
            const w = [];
            for (let x = 10; x <= 64; x++) if (x < 33 || x > 40) w.push(wall(x, 17));
            for (let y = 5; y <= 29; y++) if (y < 14 || y > 20) w.push(wall(37, y));
            [wall(10,17), wall(11,17), wall(12,17)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            [wall(62,17), wall(63,17), wall(64,17)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            [wall(37,5), wall(37,6), wall(37,7)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            [wall(37,27), wall(37,28), wall(37,29)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            return w;
        })()
    },
    {
        name: '🗿 Pilares',
        walls: (() => {
            const w = [];
            const clusters = [
                [15,8], [18,8], [15,11], [18,11],
                [56,8], [59,8], [56,11], [59,11],
                [15,23], [18,23], [15,26], [18,26],
                [56,23], [59,23], [56,26], [59,26],
                [36,6], [38,6], [36,8], [38,8],
                [36,26], [38,26], [36,28], [38,28],
                [6,17], [9,17],
                [65,17], [68,17],
                [24,14], [30,14], [24,20], [30,20],
                [44,14], [50,14], [44,20], [50,20],
            ];
            clusters.forEach(([x,y]) => w.push(wall(x, y)));
            return w;
        })()
    },
    {
        name: '🏰 Fortaleza',
        walls: (() => {
            const w = [];
            for (let x = 3; x <= 71; x++) { w.push(wall(x, 2)); w.push(wall(x, 32)); }
            for (let y = 3; y <= 31; y++) { w.push(wall(3, y)); w.push(wall(71, y)); }
            [wall(35,2), wall(36,2), wall(37,2), wall(38,2)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            [wall(35,32), wall(36,32), wall(37,32), wall(38,32)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            [wall(3,15), wall(3,16), wall(3,17)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            [wall(71,15), wall(71,16), wall(71,17)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            for (let x = 30; x <= 44; x++) { w.push(wall(x, 12)); w.push(wall(x, 22)); }
            for (let y = 13; y <= 21; y++) { w.push(wall(30, y)); w.push(wall(44, y)); }
            [wall(37,12), wall(38,12), wall(37,22), wall(38,22)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            return w;
        })()
    },
    {
        name: '🌀 Corredores',
        walls: (() => {
            const w = [];
            for (let x = 8; x <= 30; x++) w.push(wall(x, 10));
            for (let y = 10; y <= 24; y++) w.push(wall(30, y));
            for (let x = 30; x <= 50; x++) w.push(wall(x, 24));
            for (let y = 10; y <= 24; y++) w.push(wall(50, y));
            for (let x = 50; x <= 66; x++) w.push(wall(x, 10));
            for (let y = 4; y <= 8; y++) w.push(wall(18, y));
            for (let y = 26; y <= 30; y++) w.push(wall(42, y));
            for (let x = 10; x <= 14; x++) w.push(wall(x, 28));
            for (let x = 60; x <= 64; x++) w.push(wall(x, 6));
            [wall(30,10), wall(30,11)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            [wall(50,24), wall(50,23)].forEach(p => { const i = w.findIndex(w => w.x===p.x&&w.y===p.y); if(i>=0) w.splice(i,1); });
            return w;
        })()
    }
];

// ========== CRIAÇÃO DE LOBBIES ==========

function createLobby(index) {
    return {
        index,
        players: new Map(),   // ws -> { id, ready, nickname }
        bots: new Map(),       // id -> { id, nickname }
        gameState: {
            snakes: [],
            running: false,
            scores: Array(8).fill(0),
            kills: Array(8).fill(0),
            killPoints: Array(8).fill(0),
            speed: 95,
            gridWidth: 75,
            gridHeight: 35,
            currentMap: undefined
        },
        tournament: {
            active: false,
            currentRound: 0,
            maxRounds: 5,
            scores: Array(8).fill(0),
            kills: Array(8).fill(0),
            killPoints: Array(8).fill(0),
            nextRoundTimeout: null,
            mapMode: 'dynamic',      // 'classic' (1 mapa sem obstáculos) ou 'dynamic' (5 mapas)
            mapVotes: { classic: 0, dynamic: 0 }  // votos dos jogadores
        },
        countdown: {
            interval: null,
            time: 10,
            active: false
        },
        gameLoop: null,
        pregameTimeout: null,
        roundMapOrder: [],
        tickCount: 0
    };
}

const lobbies = Array.from({ length: LOBBY_COUNT }, (_, i) => createLobby(i));

// ========== FUNÇÕES DE LOBBY ==========

function getLobby(index) {
    if (index >= 0 && index < LOBBY_COUNT) return lobbies[index];
    return null;
}

function getLobbyByWs(ws) {
    if (ws.lobbyIndex !== undefined) return getLobby(ws.lobbyIndex);
    return null;
}

function broadcast(lobbyIndex, data) {
    const msg = JSON.stringify(data);
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN && client.lobbyIndex === lobbyIndex) {
            client.send(msg);
        }
    });
}

function broadcastAll(data) {
    const msg = JSON.stringify(data);
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) client.send(msg);
    });
}

function getAllPlayers(lobby) {
    const list = [];
    lobby.players.forEach(p => list.push({ id: p.id, name: p.nickname, color: COLORS[p.id], ready: p.ready, isBot: false }));
    lobby.bots.forEach(b => list.push({ id: b.id, name: b.nickname, color: COLORS[b.id], ready: true, isBot: true }));
    return list;
}

function getPlayerNamesMap(lobby) {
    const map = {};
    lobby.players.forEach(p => { map[p.id] = p.nickname; });
    lobby.bots.forEach(b => { map[b.id] = b.nickname; });
    return map;
}

function broadcastPlayersList(lobby) {
    broadcast(lobby.index, { type: 'playersList', players: getAllPlayers(lobby) });
}

function checkAllReady(lobby) {
    const total = lobby.players.size + lobby.bots.size;
    if (total < 2) return false;
    let allReady = true;
    lobby.players.forEach(p => { if (!p.ready) allReady = false; });
    return allReady;
}

function findFreeSlot(lobby) {
    for (let i = 0; i < 8; i++) {
        let taken = false;
        lobby.players.forEach(p => { if (p.id === i) taken = true; });
        lobby.bots.forEach(b => { if (b.id === i) taken = true; });
        if (!taken) return i;
    }
    return -1;
}

function shuffleMaps(lobby) {
    lobby.roundMapOrder = [0, 1, 2, 3, 4];
    for (let i = lobby.roundMapOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [lobby.roundMapOrder[i], lobby.roundMapOrder[j]] = [lobby.roundMapOrder[j], lobby.roundMapOrder[i]];
    }
}

// ========== BOT AI ==========

function isMapWall(lobby, x, y) {
    const mapIdx = lobby.gameState.currentMap;
    if (mapIdx === undefined || mapIdx < 0 || mapIdx >= MAPS.length) return false;
    return MAPS[mapIdx].walls.some(w => w.x === x && w.y === y);
}

function wouldCollide(lobby, x, y, snakeId) {
    const key = `${x},${y}`;
    // Usar collisionSet se disponível (chamada externa pode não ter)
    if (lobby._collisionSet) return lobby._collisionSet.has(key);
    // Fallback (menos optimizado)
    if (isMapWall(lobby, x, y)) return true;
    for (const other of lobby.gameState.snakes) {
        if (other.id === snakeId) continue;
        for (const segment of other.body) {
            if (segment.x === x && segment.y === y) return true;
        }
    }
    return false;
}

// Flood fill optimizado — usa arrays planos em vez de objects para reduzir GC pressure
function floodFillCount(startX, startY, occupied, maxSteps, gridW, gridH) {
    const visited = new Set();
    // Arrays planos: x[], y[], dist[] — muito mais rápidos que objects
    const qx = [startX];
    const qy = [startY];
    const qd = [0];
    let count = 0;
    let qi = 0;
    while (qi < qx.length) {
        const cx = qx[qi];
        const cy = qy[qi];
        const dist = qd[qi];
        qi++;
        const key = (cx << 8) | cy; // Bitwise key mais rápido que string template
        if (visited.has(key) || occupied.has(key)) continue;
        if (dist > maxSteps) continue;
        visited.add(key);
        count++;
        const nd = dist + 1;
        // Norte
        let ny = cy - 1; if (ny < 0) ny = gridH - 1;
        let nkey = (cx << 8) | ny;
        if (!visited.has(nkey)) { qx.push(cx); qy.push(ny); qd.push(nd); }
        // Sul
        ny = cy + 1; if (ny >= gridH) ny = 0;
        nkey = (cx << 8) | ny;
        if (!visited.has(nkey)) { qx.push(cx); qy.push(ny); qd.push(nd); }
        // Oeste
        let nx = cx - 1; if (nx < 0) nx = gridW - 1;
        nkey = (nx << 8) | cy;
        if (!visited.has(nkey)) { qx.push(nx); qy.push(cy); qd.push(nd); }
        // Este
        nx = cx + 1; if (nx >= gridW) nx = 0;
        nkey = (nx << 8) | cy;
        if (!visited.has(nkey)) { qx.push(nx); qy.push(cy); qd.push(nd); }
    }
    return count;
}

function evaluateDirection(lobby, snake, dir, collisionSet) {
    const head = snake.body[0];
    const gs = lobby.gameState;
    let x = head.x + dir.x;
    let y = head.y + dir.y;
    x = ((x % gs.gridWidth) + gs.gridWidth) % gs.gridWidth;
    y = ((y % gs.gridHeight) + gs.gridHeight) % gs.gridHeight;

    const posKey = `${x},${y}`;
    if (collisionSet.has(posKey)) return -100000;

    // Flood fill optimizado — maxSteps 12 (era 15) para reduzir computação
    const spaceCount = floodFillCount(x, y, collisionSet, 12, gs.gridWidth, gs.gridHeight);

    // Vizinhos abertos — verificar só 4 direcções
    let openNeighbors = 0;
    let nx, ny;
    nx = x; ny = y - 1; if (ny < 0) ny = gs.gridHeight - 1;
    if (!collisionSet.has(`${nx},${ny}`)) openNeighbors++;
    nx = x; ny = y + 1; if (ny >= gs.gridHeight) ny = 0;
    if (!collisionSet.has(`${nx},${ny}`)) openNeighbors++;
    nx = x - 1; ny = y; if (nx < 0) nx = gs.gridWidth - 1;
    if (!collisionSet.has(`${nx},${ny}`)) openNeighbors++;
    nx = x + 1; ny = y; if (nx >= gs.gridWidth) nx = 0;
    if (!collisionSet.has(`${nx},${ny}`)) openNeighbors++;

    // Attack bonus — só verificar cabeças das outras cobras (não todos os segments)
    let attackBonus = 0;
    for (const other of gs.snakes) {
        if (other.id === snake.id || !other.alive || other.body.length === 0) continue;
        const oh = other.body[0]; // Só cabeça
        const dist = Math.abs(x - oh.x) + Math.abs(y - oh.y);
        if (dist < 8) attackBonus += (8 - dist) * 12;
    }

    // Proximity penalty — só cabeças e 2 primeiros segments
    let proximityPenalty = 0;
    for (const other of gs.snakes) {
        if (other.id === snake.id) continue;
        const checkLen = Math.min(other.body.length, 3);
        for (let i = 0; i < checkLen; i++) {
            const seg = other.body[i];
            const dist = Math.abs(x - seg.x) + Math.abs(y - seg.y);
            if (dist <= 2) proximityPenalty += (3 - dist) * 15;
        }
    }

    const centerBonus = 30 - (Math.abs(x - gs.gridWidth / 2) + Math.abs(y - gs.gridHeight / 2));
    const score = attackBonus * 1.5 + spaceCount * 2 + openNeighbors * 10 + Math.max(0, centerBonus) * 0.3 - proximityPenalty;
    return score;
}

function updateBotDirections(lobby) {
    // Construir collisionSet UMA VEZ por tick para todos os bots
    const collisionSet = buildCollisionSet(lobby);
    lobby._collisionSet = collisionSet;

    for (const [id] of lobby.bots) {
        const snake = lobby.gameState.snakes.find(s => s.id === id);
        if (!snake || !snake.alive) continue;

        const possibleDirs = [
            { x: 0, y: -1 }, { x: 0, y: 1 },
            { x: -1, y: 0 }, { x: 1, y: 0 }
        ].filter(d => !(d.x === -snake.dir.x && d.y === -snake.dir.y));

        if (possibleDirs.length === 0) continue;

        let bestDir = possibleDirs[0];
        let bestScore = -Infinity;
        for (const dir of possibleDirs) {
            const score = evaluateDirection(lobby, snake, dir, collisionSet);
            if (score > bestScore) { bestScore = score; bestDir = dir; }
        }

        if (possibleDirs.length > 1) {
            const rand = Math.random();
            if (rand < 0.10) {
                bestDir = possibleDirs[Math.floor(Math.random() * possibleDirs.length)];
            } else if (rand < 0.20) {
                const scored = possibleDirs.map(d => ({ dir: d, score: evaluateDirection(lobby, snake, d, collisionSet) }));
                scored.sort((a, b) => b.score - a.score);
                bestDir = scored[Math.min(1, scored.length - 1)].dir;
            }
        }
        snake.dir = bestDir;
    }

    // Limpar cache
    lobby._collisionSet = null;
}

// ========== COLISÃO (OPTIMIZADA COM SETS) ==========

// Cache de posições ocupadas — reconstruído por tick
function buildCollisionSet(lobby) {
    const set = new Set();
    const gs = lobby.gameState;
    const mapIdx = gs.currentMap;
    // Paredes do mapa
    if (mapIdx !== undefined && mapIdx >= 0 && mapIdx < MAPS.length) {
        MAPS[mapIdx].walls.forEach(w => set.add(`${w.x},${w.y}`));
    }
    // Corpos de TODAS as cobras (incluindo mortas — rasto permanente)
    for (const snake of gs.snakes) {
        for (const seg of snake.body) {
            set.add(`${seg.x},${seg.y}`);
        }
    }
    return set;
}

// Lookup de parede O(1) — cache por tick
function buildWallSet(lobby) {
    const set = new Set();
    const mapIdx = lobby.gameState.currentMap;
    if (mapIdx !== undefined && mapIdx >= 0 && mapIdx < MAPS.length) {
        MAPS[mapIdx].walls.forEach(w => set.add(`${w.x},${w.y}`));
    }
    return set;
}

function isWallSet(wallSet, x, y) {
    return wallSet.has(`${x},${y}`);
}

// checkCollision optimizado — usa collisionSet O(1) em vez de loops aninhados
function checkCollision(lobby, head, snakeId, collisionSet) {
    const key = `${head.x},${head.y}`;
    // Colisão com paredes ou corpos — O(1) via Set
    if (collisionSet.has(key)) {
        // Verificar se é auto-colisão ou colisão com outra cobra
        const snake = lobby.gameState.snakes.find(s => s.id === snakeId);
        if (snake) {
            // Auto-colisão (corpo da própria cobra, exceto cauda que vai mover)
            for (let i = 0; i < snake.body.length - 1; i++) {
                if (snake.body[i].x === head.x && snake.body[i].y === head.y) {
                    return { collided: true, killedBy: -1 };
                }
            }
        }
        // Colisão com outra cobra
        for (const other of lobby.gameState.snakes) {
            if (other.id === snakeId) continue;
            for (const segment of other.body) {
                if (segment.x === head.x && segment.y === head.y) {
                    return { collided: true, killedBy: other.alive ? other.id : -1 };
                }
            }
        }
        // É parede do mapa
        return { collided: true, killedBy: -1 };
    }
    return { collided: false, killedBy: -1 };
}

// ========== LÓGICA DO JOGO ==========

function moveSnakes(lobby) {
    lobby.tickCount++;
    updateBotDirections(lobby);

    const gs = lobby.gameState;
    // Usar collisionSet (já construído em updateBotDirections) em vez de wallSet
    const collisionSet = lobby._collisionSet || buildCollisionSet(lobby);

    for (const snake of gs.snakes) {
        if (!snake.alive) continue;

        const head = { ...snake.body[0] };
        head.x += snake.dir.x;
        head.y += snake.dir.y;

        if (head.x < 0) head.x = gs.gridWidth - 1;
        if (head.x >= gs.gridWidth) head.x = 0;
        if (head.y < 0) head.y = gs.gridHeight - 1;
        if (head.y >= gs.gridHeight) head.y = 0;

        const result = checkCollision(lobby, head, snake.id, collisionSet);
        if (result.collided) {
            snake.alive = false;
            // Mecânica de rasto: corpo morto fica permanentemente no campo
            // não se elimina até a ronda acabar

            if (result.killedBy >= 0) {
                gs.kills[result.killedBy] = (gs.kills[result.killedBy] || 0) + 1;
                gs.killPoints[result.killedBy] = (gs.killPoints[result.killedBy] || 0) + 25;
                gs.scores[result.killedBy] = (gs.scores[result.killedBy] || 0) + 25;
            }

            broadcast(lobby.index, { type: 'death', playerId: snake.id, killedBy: result.killedBy, x: head.x, y: head.y });
            continue;
        }

        snake.body.unshift(head);
        gs.scores[snake.id] += 1;
        // Rasto permanente: nunca remove a cauda — a cobra cria um rasto contínuo
    }

    const aliveSnakes = gs.snakes.filter(s => s.alive);
    const totalCount = gs.snakes.length;

    if (totalCount > 1 && aliveSnakes.length <= 1) {
        endRound(lobby, aliveSnakes.length === 1 ? aliveSnakes[0].id : -1);
    } else if (totalCount === 1 && aliveSnakes.length === 0) {
        endRound(lobby, -1);
    }
    // NOTA: corpos mortos NÃO são removidos — ficam como obstáculos até a ronda acabar
}

function endRound(lobby, winnerId) {
    const gs = lobby.gameState;
    const t = lobby.tournament;
    gs.running = false;
    if (lobby.pregameTimeout) { clearTimeout(lobby.pregameTimeout); lobby.pregameTimeout = null; }
    if (lobby.gameLoop) { clearInterval(lobby.gameLoop); lobby.gameLoop = null; }

    if (winnerId >= 0) gs.scores[winnerId] += 50;

    for (let i = 0; i < 8; i++) {
        t.scores[i] += gs.scores[i];
        t.kills[i] += gs.kills[i];
        t.killPoints[i] += gs.killPoints[i];
    }

    const playerNamesMap = getPlayerNamesMap(lobby);

    if (t.currentRound < t.maxRounds) {
        broadcast(lobby.index, {
            type: 'roundover',
            round: t.currentRound,
            winner: winnerId,
            roundScores: gs.scores,
            roundKills: gs.kills,
            roundKillPoints: gs.killPoints,
            tournamentScores: t.scores,
            tournamentKills: t.kills,
            tournamentKillPoints: t.killPoints,
            playerNamesMap,
            nextRoundIn: 7
        });
        t.nextRoundTimeout = setTimeout(() => {
            t.currentRound++;
            startRound(lobby);
        }, 7000);
    } else {
        const connectedIds = Array.from(getAllPlayers(lobby)).map(p => p.id);

        let maxKills = -1;
        const mvpIds = [];
        for (let i = 0; i < 8; i++) {
            if (!connectedIds.includes(i)) continue;
            const k = t.kills[i] || 0;
            if (k > maxKills) { maxKills = k; mvpIds.length = 0; mvpIds.push(i); }
            else if (k === maxKills && k > 0) { mvpIds.push(i); }
        }
        mvpIds.forEach(id => { t.scores[id] += 100; });

        let championId = -1, maxScore = -1;
        for (let i = 0; i < 8; i++) {
            if (connectedIds.includes(i) && t.scores[i] > maxScore) {
                maxScore = t.scores[i];
                championId = i;
            }
        }

        const historyEntry = {
            id: historyIdCounter++,
            date: new Date().toISOString(),
            lobby: lobby.index + 1,
            champion: championId,
            championName: playerNamesMap[championId] || 'Desconhecido',
            mvp: mvpIds,
            players: getAllPlayers(lobby).map(p => ({ id: p.id, name: p.name })),
            tournamentScores: [...t.scores],
            tournamentKills: [...t.kills],
            tournamentKillPoints: [...t.killPoints],
            totalRounds: t.currentRound
        };
        tournamentHistory.unshift(historyEntry);
        if (tournamentHistory.length > 20) tournamentHistory.pop();
        try { fs.writeFileSync(path.join(__dirname, 'history.json'), JSON.stringify(tournamentHistory, null, 2)); } catch(e) {}

        broadcast(lobby.index, {
            type: 'tournamentover',
            champion: championId,
            mvp: mvpIds,
            tournamentScores: t.scores,
            tournamentKills: t.kills,
            tournamentKillPoints: t.killPoints,
            playerNamesMap,
            backToLobbyIn: 10
        });
        // Notificar TODOS os clientes do novo histórico (global)
        broadcastAll({ type: 'history_update', history: tournamentHistory });
        setTimeout(() => resetTournament(lobby), 10000);
    }
}

function startRound(lobby) {
    const gs = lobby.gameState;
    gs.snakes = [];
    gs.scores = Array(8).fill(0);
    gs.kills = Array(8).fill(0);
    gs.killPoints = Array(8).fill(0);
    lobby.tickCount = 0;

    // Modo clássico: mapa sem obstáculos. Dinâmico: um dos 5 mapas aleatórios
    const isClassic = lobby.tournament.mapMode === 'classic';
    const mapIdx = isClassic ? -1 : lobby.roundMapOrder[(lobby.tournament.currentRound - 1) % lobby.roundMapOrder.length];
    gs.currentMap = mapIdx;
    gs.mapName = isClassic ? 'Clássico' : (MAPS[mapIdx] ? MAPS[mapIdx].name : 'Arena');
    const mapWalls = isClassic ? [] : (MAPS[mapIdx] ? MAPS[mapIdx].walls : []);

    const occupiedPositions = new Set();
    mapWalls.forEach(w => occupiedPositions.add(`${w.x},${w.y}`));
    const snakeConfigs = [];

    function wrapX(val) { return ((val % gs.gridWidth) + gs.gridWidth) % gs.gridWidth; }
    function wrapY(val) { return ((val % gs.gridHeight) + gs.gridHeight) % gs.gridHeight; }

    function generateRandomSnakePos(id) {
        const dirs = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
        let attempts = 0;
        while (attempts < 200) {
            attempts++;
            const dir = dirs[Math.floor(Math.random() * dirs.length)];
            const headX = 4 + Math.floor(Math.random() * (gs.gridWidth - 8));
            const headY = 4 + Math.floor(Math.random() * (gs.gridHeight - 8));
            const body = [
                { x: headX, y: headY },
                { x: wrapX(headX - dir.x), y: wrapY(headY - dir.y) },
                { x: wrapX(headX - dir.x * 2), y: wrapY(headY - dir.y * 2) }
            ];
            let overlaps = false;
            for (const seg of body) {
                const key = `${seg.x},${seg.y}`;
                if (occupiedPositions.has(key)) { overlaps = true; break; }
            }
            if (overlaps) continue;
            let tooClose = false;
            for (const cfg of snakeConfigs) {
                const dx = Math.abs(headX - cfg.body[0].x);
                const dy = Math.abs(headY - cfg.body[0].y);
                if (dx + dy < 10) { tooClose = true; break; }
            }
            if (tooClose) continue;

            // Verificar que a cabeça tem espaço livre à frente (mínimo 3 células)
            let hasSpace = true;
            for (let step = 1; step <= 3; step++) {
                const checkX = wrapX(headX + dir.x * step);
                const checkY = wrapY(headY + dir.y * step);
                if (occupiedPositions.has(`${checkX},${checkY}`)) {
                    hasSpace = false;
                    break;
                }
            }
            if (!hasSpace) continue;

            // Verificar que tem espaço livre nos lados (pelo menos 1 lado livre)
            const sideDir1 = { x: -dir.y, y: dir.x };
            const sideDir2 = { x: dir.y, y: -dir.x };
            const sideX1 = wrapX(headX + sideDir1.x);
            const sideY1 = wrapY(headY + sideDir1.y);
            const sideX2 = wrapX(headX + sideDir2.x);
            const sideY2 = wrapY(headY + sideDir2.y);
            const sideBlocked = occupiedPositions.has(`${sideX1},${sideY1}`) && occupiedPositions.has(`${sideX2},${sideY2}`);
            if (sideBlocked) continue;

            // Tudo OK — usar esta posição
            for (const seg of body) occupiedPositions.add(`${seg.x},${seg.y}`);
            snakeConfigs.push({ id, body, dir });
            return { body, dir };
        }
        // Fallback: posição segura garantida
        const fd = dirs[id % 4];
        const fx = 5 + (id % 6) * 10;
        const fy = 5 + Math.floor(id / 4) * 10;
        const fb = [
            { x: fx, y: fy },
            { x: wrapX(fx - fd.x), y: wrapY(fy - fd.y) },
            { x: wrapX(fx - fd.x * 2), y: wrapY(fy - fd.y * 2) }
        ];
        for (const seg of fb) occupiedPositions.add(`${seg.x},${seg.y}`);
        snakeConfigs.push({ id, body: fb, dir: fd });
        return { body: fb, dir: fd };
    }

    const activeIds = [];
    lobby.players.forEach(p => activeIds.push({ id: p.id, nickname: p.nickname, isBot: false }));
    lobby.bots.forEach(b => activeIds.push({ id: b.id, nickname: b.nickname, isBot: true }));

    for (let i = activeIds.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [activeIds[i], activeIds[j]] = [activeIds[j], activeIds[i]];
    }

    activeIds.forEach(entry => {
        const pos = generateRandomSnakePos(entry.id);
        gs.snakes.push({
            id: entry.id,
            name: entry.nickname,
            body: pos.body,
            dir: pos.dir,
            alive: true,
            color: COLORS[entry.id]
        });
    });

    if (lobby.pregameTimeout) { clearTimeout(lobby.pregameTimeout); lobby.pregameTimeout = null; }

    const mapName = gs.mapName || (MAPS[mapIdx] ? MAPS[mapIdx].name : 'Arena');
    broadcast(lobby.index, {
        type: 'pregame',
        snakes: gs.snakes,
        gridWidth: gs.gridWidth,
        gridHeight: gs.gridHeight,
        round: lobby.tournament.currentRound,
        maxRounds: lobby.tournament.maxRounds,
        playerNamesMap: getPlayerNamesMap(lobby),
        mapWalls: mapWalls,
        mapName: mapName
    });

    lobby.pregameTimeout = setTimeout(() => {
        lobby.pregameTimeout = null;
        gs.running = true;
        lobby.gameLoop = setInterval(() => {
            moveSnakes(lobby);
            broadcast(lobby.index, {
                type: 'state',
                snakes: gs.snakes,
                scores: gs.scores,
                kills: gs.kills,
                tournamentScores: lobby.tournament.scores,
                tournamentKills: lobby.tournament.kills
            });
        }, gs.speed);

        broadcast(lobby.index, {
            type: 'start',
            snakes: gs.snakes,
            gridWidth: gs.gridWidth,
            gridHeight: gs.gridHeight,
            round: lobby.tournament.currentRound,
            maxRounds: lobby.tournament.maxRounds,
            playerNamesMap: getPlayerNamesMap(lobby),
            mapWalls: mapWalls,
            mapName: mapName
        });
    }, 4000);
}

function startTournament(lobby) {
    if (lobby.tournament.nextRoundTimeout) clearTimeout(lobby.tournament.nextRoundTimeout);
    lobby.tournament.active = true;
    lobby.tournament.currentRound = 1;
    lobby.tournament.scores = Array(8).fill(0);
    lobby.tournament.kills = Array(8).fill(0);
    lobby.tournament.killPoints = Array(8).fill(0);
    shuffleMaps(lobby);
    startRound(lobby);
}

function startCountdown(lobby) {
    if (lobby.countdown.active) return;
    lobby.countdown.active = true;
    lobby.countdown.time = 10;
    broadcast(lobby.index, { type: 'countdown', time: lobby.countdown.time });
    lobby.countdown.interval = setInterval(() => {
        lobby.countdown.time--;
        if (lobby.countdown.time > 0) {
            broadcast(lobby.index, { type: 'countdown', time: lobby.countdown.time });
        } else {
            clearInterval(lobby.countdown.interval);
            lobby.countdown.interval = null;
            lobby.countdown.active = false;
            startTournament(lobby);
        }
    }, 1000);
}

function cancelCountdown(lobby) {
    if (!lobby.countdown.active) return;
    if (lobby.countdown.interval) { clearInterval(lobby.countdown.interval); lobby.countdown.interval = null; }
    lobby.countdown.active = false;
    lobby.countdown.time = 10;
    broadcast(lobby.index, { type: 'countdown_cancelled' });
}

function resetTournament(lobby) {
    lobby.tournament.active = false;
    lobby.tournament.currentRound = 0;
    lobby.tournament.scores = Array(8).fill(0);
    lobby.tournament.kills = Array(8).fill(0);
    lobby.tournament.killPoints = Array(8).fill(0);
    lobby.gameState.running = false;
    if (lobby.pregameTimeout) { clearTimeout(lobby.pregameTimeout); lobby.pregameTimeout = null; }
    if (lobby.gameLoop) { clearInterval(lobby.gameLoop); lobby.gameLoop = null; }
    cancelCountdown(lobby);
    lobby.players.forEach(p => { p.ready = false; });
    broadcast(lobby.index, { type: 'lobby_reset' });
    broadcastPlayersList(lobby);
}

// ========== WEBSOCKET ==========

wss.on('connection', (ws) => {
    console.log('Jogador conectado');
    ws.lobbyIndex = -1; // Ainda não atribuído a nenhum lobby

    ws.send(JSON.stringify({
        type: 'init',
        gridWidth: 75,
        gridHeight: 35,
        colors: COLORS,
        names: DEFAULT_NAMES,
        lobbies: LOBBY_COUNT
    }));

    // Enviar histórico ao novo cliente
    ws.send(JSON.stringify({ type: 'history_update', history: tournamentHistory }));

    // Broadcast do estado inicial dos lobbies
    function broadcastLobbyCounts() {
        const counts = lobbies.map(l => ({ lobby: l.index + 1, count: getAllPlayers(l).length }));
        broadcastAll({ type: 'lobby_counts', counts });
    }
    broadcastLobbyCounts();

    // Heartbeat: ping a cada 10s para detetar desconexões rápidas
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);

            switch (data.type) {
                case 'join': {
                    const lobbyIndex = data.lobby ? data.lobby - 1 : 0;
                    if (lobbyIndex < 0 || lobbyIndex >= LOBBY_COUNT) {
                        ws.send(JSON.stringify({ type: 'error', message: 'Lobby inválido!' }));
                        return;
                    }
                    const lobby = lobbies[lobbyIndex];
                    const playerIndex = data.playerId;
                    const nickname = data.nickname ? data.nickname.trim().substring(0, 12) : '';
                    if (!nickname) {
                        ws.send(JSON.stringify({ type: 'error', message: 'O Nickname é obrigatório!' }));
                        return;
                    }
                    if (playerIndex >= 0 && playerIndex < 8) {
                        let occupied = false;
                        lobby.players.forEach(p => { if (p.id === playerIndex) occupied = true; });
                        if (!occupied) {
                            // Se estava noutro lobby, sair primeiro
                            if (ws.lobbyIndex >= 0 && ws.lobbyIndex !== lobbyIndex) {
                                const oldLobby = lobbies[ws.lobbyIndex];
                                oldLobby.players.delete(ws);
                                broadcastPlayersList(oldLobby);
                            }
                            // Se um bot estiver nesse slot, remove-o
                            if (lobby.bots.has(playerIndex)) {
                                lobby.bots.delete(playerIndex);
                            }
                            ws.lobbyIndex = lobbyIndex;
                            lobby.players.set(ws, { id: playerIndex, ready: false, nickname });
                            ws.send(JSON.stringify({ type: 'joined', playerId: playerIndex, color: COLORS[playerIndex], name: nickname, lobby: lobbyIndex + 1 }));
                            broadcastPlayersList(lobby);
                            broadcastLobbyCounts();
                        } else {
                            ws.send(JSON.stringify({ type: 'error', message: 'Cor já ocupada!' }));
                        }
                    }
                    break;
                }

                case 'ready': {
                    const lobby = getLobbyByWs(ws);
                    if (!lobby) break;
                    const pState = lobby.players.get(ws);
                    if (pState !== undefined) {
                        pState.ready = data.ready;
                        broadcastPlayersList(lobby);
                        if (checkAllReady(lobby)) {
                            if (!lobby.gameState.running && !lobby.tournament.active && !lobby.countdown.active) {
                                startCountdown(lobby);
                            }
                        } else {
                            if (lobby.countdown.active) cancelCountdown(lobby);
                        }
                    }
                    break;
                }

                case 'map_vote': {
                    const lobby = getLobbyByWs(ws);
                    if (!lobby) break;
                    const mode = data.mode;
                    if (mode !== 'classic' && mode !== 'dynamic') break;
                    // Toggle: se clicar no mesmo modo, remove voto; se clicar noutro, troca
                    if (ws._mapVote === mode) {
                        ws._mapVote = null; // Remove voto
                    } else {
                        ws._mapVote = mode; // Vota neste modo
                    }
                    // Recontar todos os votos
                    lobby.tournament.mapVotes = { classic: 0, dynamic: 0 };
                    lobby.players.forEach((p, playerWs) => {
                        if (playerWs._mapVote === 'classic') lobby.tournament.mapVotes.classic++;
                        else if (playerWs._mapVote === 'dynamic') lobby.tournament.mapVotes.dynamic++;
                    });
                    // Determinar o modo com mais votos (default: 'dynamic' se empate ou 0)
                    const classicVotes = lobby.tournament.mapVotes.classic;
                    const dynamicVotes = lobby.tournament.mapVotes.dynamic;
                    if (classicVotes === 0 && dynamicVotes === 0) {
                        lobby.tournament.mapMode = 'dynamic';
                    } else {
                        lobby.tournament.mapMode = classicVotes >= dynamicVotes ? 'classic' : 'dynamic';
                    }
                    // Broadcast estado dos votos
                    broadcast(lobby.index, {
                        type: 'map_votes',
                        classic: lobby.tournament.mapVotes.classic,
                        dynamic: lobby.tournament.mapVotes.dynamic,
                        currentMode: lobby.tournament.mapMode
                    });
                    break;
                }

                case 'direction': {
                    const lobby = getLobbyByWs(ws);
                    if (!lobby || !lobby.gameState.running) break;
                    const player = lobby.players.get(ws);
                    if (player !== undefined) {
                        const snake = lobby.gameState.snakes.find(s => s.id === player.id);
                        if (snake && snake.alive) {
                            const dir = data.dir;
                            if ((dir.x !== 0 || dir.y !== 0) &&
                                (snake.dir.x !== -dir.x || snake.dir.y !== -dir.y)) {
                                snake.dir = dir;
                            }
                        }
                    }
                    break;
                }

                case 'add_bot': {
                    const lobby = getLobbyByWs(ws);
                    if (!lobby || lobby.gameState.running || lobby.tournament.active || lobby.countdown.active) break;
                    const slot = findFreeSlot(lobby);
                    if (slot >= 0) {
                        const usedNames = new Set();
                        lobby.bots.forEach(b => usedNames.add(b.nickname));
                        let botName = BOT_NAMES[slot];
                        if (usedNames.has(botName)) {
                            let i = 2;
                            while (usedNames.has(`🤖 Bot ${i}`)) i++;
                            botName = `🤖 Bot ${i}`;
                        }
                        lobby.bots.set(slot, { id: slot, nickname: botName });
                        broadcastPlayersList(lobby);
                        if (checkAllReady(lobby) && !lobby.gameState.running && !lobby.tournament.active && !lobby.countdown.active) {
                            startCountdown(lobby);
                        }
                        broadcastLobbyCounts();
                    }
                    break;
                }

                case 'remove_bot': {
                    const lobby = getLobbyByWs(ws);
                    if (!lobby || lobby.gameState.running || lobby.tournament.active || lobby.countdown.active) break;
                    if (lobby.bots.size === 0) break;
                    let maxId = -1;
                    lobby.bots.forEach((b, id) => { if (id > maxId) maxId = id; });
                    lobby.bots.delete(maxId);
                    broadcastPlayersList(lobby);
                    if (lobby.countdown.active && !checkAllReady(lobby)) cancelCountdown(lobby);
                    broadcastLobbyCounts();
                    break;
                }

                case 'remove_bots': {
                    const lobby = getLobbyByWs(ws);
                    if (!lobby || lobby.gameState.running || lobby.tournament.active || lobby.countdown.active) break;
                    lobby.bots.clear();
                    broadcastPlayersList(lobby);
                    if (lobby.countdown.active) cancelCountdown(lobby);
                    broadcastLobbyCounts();
                    break;
                }
            }
        } catch (e) {
            console.error('Erro ao processar mensagem:', e);
        }
    });

    ws.on('close', () => {
        if (ws.lobbyIndex >= 0 && ws.lobbyIndex < LOBBY_COUNT) {
            const lobby = lobbies[ws.lobbyIndex];
            lobby.players.delete(ws);
            broadcastPlayersList(lobby);
            if (lobby.countdown.active && !checkAllReady(lobby)) cancelCountdown(lobby);
            if (lobby.tournament.active && !lobby.gameState.running && lobby.players.size === 0) {
                resetTournament(lobby);
            } else if (lobby.players.size === 0 && lobby.bots.size === 0) {
                resetTournament(lobby);
            }
            // Atualizar contagens globais
            const counts = lobbies.map(l => ({ lobby: l.index + 1, count: getAllPlayers(l).length }));
            broadcastAll({ type: 'lobby_counts', counts });
        }
        console.log('Jogador desconectado');
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Battle Snakes server running on port ${PORT} with ${LOBBY_COUNT} lobbies`);

    // Ping a cada 10s para limpar conexões mortas
    const pingInterval = setInterval(() => {
        wss.clients.forEach(ws => {
            if (ws.isAlive === false) {
                ws.terminate();
                return;
            }
            ws.isAlive = false;
            ws.ping();
        });
    }, 10000);
});
