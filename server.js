const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const path = require("path");
const { v4: uuidv4 } = require("uuid"); // for unique IDs

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Serve public folder
app.use(express.static(path.join(__dirname, "public")));

// Keep track of clients
const clients = new Map(); // key: clientId, value: ws

wss.on("connection", (ws) => {
  const clientId = uuidv4(); // assign a unique ID
  clients.set(clientId, ws);
  console.log(`Client connected: ${clientId}`);

  // Notify the new client of existing peers
  const existingPeers = Array.from(clients.keys()).filter(id => id !== clientId);
  existingPeers.forEach(peerId => {
    ws.send(JSON.stringify({ type: "new-peer", peerId }));
  });

  // Notify all existing clients about the new peer
  for (const [id, client] of clients.entries()) {
    if (id !== clientId && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type: "new-peer", peerId: clientId }));
    }
  }

  ws.on("message", (msg) => {
    try {
      const data = JSON.parse(msg.toString());

      switch (data.type) {
        case "offer":
        case "answer":
        case "candidate":
          // Send to the targeted peer
          const target = clients.get(data.target);
          if (target && target.readyState === WebSocket.OPEN) {
            target.send(JSON.stringify({ ...data, peerId: clientId }));
          }
          break;

        case "join":
          // Already handled by connection event
          break;

        case "leave":
          // Client leaving
          ws.close();
          break;
      }

    } catch (err) {
      console.error("Message error:", err);
    }
  });

  ws.on("close", () => {
    clients.delete(clientId);
    console.log(`Client disconnected: ${clientId}`);

    // Notify remaining peers
    for (const client of clients.values()) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({ type: "peer-left", peerId: clientId }));
      }
    }
  });
});

const PORT = 3333;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
