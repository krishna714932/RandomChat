const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve the frontend file
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Queue to hold users looking for a match
let waitingQueue = [];

io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);

    // Custom function to handle matching logic
    function lookForMatch() {
        // Remove user from queue if they are already in it to prevent duplicates
        waitingQueue = waitingQueue.filter(id => id !== socket.id);

        if (waitingQueue.length > 0) {
            // Match found! Pop the partner from the queue
            const partnerId = waitingQueue.shift();
            const partnerSocket = io.sockets.sockets.get(partnerId);

            if (partnerSocket) {
                // Generate a unique room ID
                const roomId = `room_${socket.id}_${partnerId}`;

                // Link both sockets to the room ID
                socket.join(roomId);
                partnerSocket.join(roomId);

                // Store metadata on the sockets so they know who they are talking to
                socket.currentRoom = roomId;
                socket.partnerId = partnerId;

                partnerSocket.currentRoom = roomId;
                partnerSocket.partnerId = socket.id;

                // Notify both clients that they are connected to a stranger
                socket.emit('matched', { isInitiator: true });
                partnerSocket.emit('matched', { isInitiator: false });
                
                console.log(`Matched: ${socket.id} with ${partnerId}`);
            } else {
                // If the partner disconnected while waiting, put this user back in queue
                waitingQueue.push(socket.id);
                socket.emit('waiting');
            }
        } else {
            // No one is waiting, add this user to the queue
            waitingQueue.push(socket.id);
            socket.emit('waiting');
            console.log(`User ${socket.id} added to queue. Queue size: ${waitingQueue.length}`);
        }
    }

    // Trigger match search when user requests it
    socket.on('find_match', () => {
        lookForMatch();
    });

    // Handle messaging between matched peers
    socket.on('send_message', (message) => {
        if (socket.currentRoom) {
            // Broadcast message to everyone else in the room
            socket.to(socket.currentRoom).emit('receive_message', message);
        }
    });

    // Handle disconnection or skipping
    function handleDisconnect() {
        // Remove from waiting queue if they were waiting
        waitingQueue = waitingQueue.filter(id => id !== socket.id);

        if (socket.currentRoom) {
            const partnerSocket = io.sockets.sockets.get(socket.partnerId);
            if (partnerSocket) {
                partnerSocket.emit('partner_disconnected');
                partnerSocket.leave(socket.currentRoom);
                partnerSocket.currentRoom = null;
                partnerSocket.partnerId = null;
            }
            socket.leave(socket.currentRoom);
            socket.currentRoom = null;
            socket.partnerId = null;
        }
    }

    socket.on('skip', () => {
        handleDisconnect();
        socket.emit('status', 'Skipped. Looking for someone new...');
        lookForMatch(); // Instantly put them back in the queue
    });

    socket.on('disconnect', () => {
        console.log(`User disconnected: ${socket.id}`);
        handleDisconnect();
    });
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
