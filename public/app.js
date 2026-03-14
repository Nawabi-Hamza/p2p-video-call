const localVideo = document.getElementById("localVideo");
const videosContainer = document.getElementById("videosContainer");
const startCameraBtn = document.getElementById("startCameraBtn");
const startCallBtn = document.getElementById("startCallBtn");
const closeCallBtn = document.getElementById("closeCallBtn");

// Use WSS if HTTPS
const protocol = location.protocol === "https:" ? "wss" : "ws";
const socket = new WebSocket(`${protocol}://${location.host}`);

// Globals
let localStream = null;
const peers = new Map(); // key: peerId, value: RTCPeerConnection
const MAX_PARTICIPANTS = 10;

// ---------- Helpers ----------
function addRemoteVideo(id) {
  let video = document.createElement("video");
  video.id = `remoteVideo-${id}`;
  video.autoplay = true;
  video.playsInline = true;
  videosContainer.appendChild(video);
  return video;
}

function removeAllRemoteVideos() {
  for (const [id] of peers) {
    const v = document.getElementById(`remoteVideo-${id}`);
    if (v) v.remove();
  }
}

// ---------- Camera ----------
async function startCamera() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });
    localVideo.srcObject = localStream;
    console.log("Camera started");
  } catch (err) {
    console.error("Camera error:", err);
    alert("Camera permission denied. Use HTTPS on mobile!");
  }
}

// ---------- Peer Connection ----------
function createPeerConnection(peerId, isOffer = false) {
  if (peers.has(peerId)) return peers.get(peerId);

  const pc = new RTCPeerConnection({
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      {
        urls: "turn:openrelay.metered.ca:80",
        username: "openrelayproject",
        credential: "openrelayproject",
      },
    ],
  });

  // Add local tracks
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

  // Remote track
  pc.ontrack = (event) => {
    let video = document.getElementById(`remoteVideo-${peerId}`);
    if (!video) video = addRemoteVideo(peerId);
    video.srcObject = event.streams[0];
  };

  // ICE candidate
  pc.onicecandidate = (event) => {
    if (event.candidate) {
      socket.send(
        JSON.stringify({
          type: "candidate",
          target: peerId,
          candidate: event.candidate,
        }),
      );
    }
  };

  peers.set(peerId, pc);
  return pc;
}

// ---------- Call ----------
async function startCall() {
  startCallBtn.style.display = "none";
  closeCallBtn.style.display = "inline-block";

  socket.send(JSON.stringify({ type: "join" }));
}

// ---------- Close Call ----------
function closeCall() {
  for (const pc of peers.values()) pc.close();
  peers.clear();
  removeAllRemoteVideos();
  closeCallBtn.style.display = "none";
  startCallBtn.style.display = "inline-block";
  socket.send(JSON.stringify({ type: "leave" }));
}

// ---------- WebSocket signaling ----------
socket.onmessage = async (event) => {
  const data = JSON.parse(event.data);

  switch (data.type) {
    case "new-peer":
      if (peers.size >= MAX_PARTICIPANTS) return;
      const pcOffer = createPeerConnection(data.peerId, true);
      const offer = await pcOffer.createOffer();
      await pcOffer.setLocalDescription(offer);
      socket.send(
        JSON.stringify({ type: "offer", target: data.peerId, offer }),
      );
      break;

    case "offer":
      const pcAnswer = createPeerConnection(data.peerId);
      await pcAnswer.setRemoteDescription(
        new RTCSessionDescription(data.offer),
      );
      const answer = await pcAnswer.createAnswer();
      await pcAnswer.setLocalDescription(answer);
      socket.send(
        JSON.stringify({ type: "answer", target: data.peerId, answer }),
      );
      break;

    case "answer":
      const pc = peers.get(data.peerId);
      if (pc)
        await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
      break;

    case "candidate":
      const pcCandidate = peers.get(data.peerId);
      if (pcCandidate)
        await pcCandidate.addIceCandidate(new RTCIceCandidate(data.candidate));
      break;

    case "peer-left":
      const v = document.getElementById(`remoteVideo-${data.peerId}`);
      if (v) v.remove();
      if (peers.has(data.peerId)) {
        peers.get(data.peerId).close();
        peers.delete(data.peerId);
      }
      break;
  }
};

// ---------- Button events ----------
startCameraBtn.onclick = startCamera;
startCallBtn.onclick = startCall;
closeCallBtn.onclick = closeCall;
