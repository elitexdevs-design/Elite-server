const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
app.use(cors());

const server = http.createServer(app);

// Socket.io initialization with CORS allowed for all origins (Netlify support)
const io = new Server(server, {
    cors: {
        origin: "*", 
        methods: ["GET", "POST"]
    }
});

// Active players storage: { socketId: { x, y, color, name } }
const players = {};
const bullets = []; // Array of: { x, y, vx, vy, ownerId }

io.on('connection', (socket) => {
    console.log(`Player connected: ${socket.id}`);

    // Spawn player with random coordinates, color, 100 HP, and 0 Score
    players[socket.id] = {
        x: Math.floor(Math.random() * 700) + 50,
        y: Math.floor(Math.random() * 500) + 50,
        angle: 0,
        hp: 100,
        score: 0,
        color: `hsl(${Math.random() * 360}, 85%, 55%)`,
        name: "Tank_" + socket.id.substring(0, 4)
    };

    socket.emit('currentPlayers', players);
    socket.broadcast.emit('newPlayer', { id: socket.id, playerInfo: players[socket.id] });

    // Handle Movement & Rotation angles
    socket.on('playerMovement', (movementData) => {
        if (players[socket.id]) {
            players[socket.id].x = movementData.x;
            players[socket.id].y = movementData.y;
            players[socket.id].angle = movementData.angle;
        }
    });

    // Handle Shooting event from client
    socket.on('shoot', () => {
        if (players[socket.id]) {
            const p = players[socket.id];
            const bulletSpeed = 8;
            
            // Spawn bullet at the edge of the tank barrel
            bullets.push({
                x: p.x + Math.cos(p.angle) * 22,
                y: p.y + Math.sin(p.angle) * 22,
                vx: Math.cos(p.angle) * bulletSpeed,
                vy: Math.sin(p.angle) * bulletSpeed,
                ownerId: socket.id
            });
        }
    });

    // ==================== WebRTC VOICE CALL SIGNALING ====================
    socket.on('relaySDP', (data) => {
        io.to(data.target).emit('sdp', { sender: socket.id, sdp: data.sdp });
    });

    socket.on('relayICE', (data) => {
        io.to(data.target).emit('ice', { sender: socket.id, ice: data.ice });
    });
    // =====================================================================

    socket.on('disconnect', () => {
        console.log(`Player disconnected: ${socket.id}`);
        delete players[socket.id];
        io.emit('playerDisconnected', socket.id);
    });
});

// 30 FPS GAME REFRESH LOOP (Server-side physics and collision check)
setInterval(() => {
    // Move bullets & check collisions
    for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.x += b.vx;
        b.y += b.vy;

        // Delete out-of-bound bullets
        if (b.x < 0 || b.x > 800 || b.y < 0 || b.y > 600) {
            bullets.splice(i, 1);
            continue;
        }

        // Bullet collision with enemy players
        let hitDetected = false;
        for (const targetId in players) {
            if (targetId !== b.ownerId) {
                const p = players[targetId];
                const dist = Math.hypot(p.x - b.x, p.y - b.y);

                if (dist < 20) { // Collision hit radius
                    p.hp -= 20; // Reduce health
                    bullets.splice(i, 1);
                    hitDetected = true;

                    // If player dies, reward shooter and respawn victim
                    if (p.hp <= 0) {
                        p.hp = 100; // Reset HP
                        p.x = Math.floor(Math.random() * 700) + 50;
                        p.y = Math.floor(Math.random() * 500) + 50;
                        
                        if (players[b.ownerId]) {
                            players[b.ownerId].score += 10; // Add 10 points
                            io.emit('chatMessageRelay', { sender: "SYSTEM", text: `🎉 ${players[b.ownerId].name} killed ${p.name}!`, color: "#ffb700" });
                        }
                    }
                    break;
                }
            }
        }
        if (hitDetected) continue;
    }

    // Broadcast synced state to all clients
    io.emit('gameUpdate', { players, bullets });
}, 1000 / 30);

app.get('/', (req, res) => {
    res.status(200).send("Combat Arena Server is Live!");
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
    console.log(`Multiplayer Server running on Port ${PORT}...`);
});
