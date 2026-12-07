const choices = ["rock", "paper", "scissors"];
const gestureMoves = {
  Closed_Fist: "rock",
  Open_Palm: "paper",
  Victory: "scissors",
};

const playerScoreElement = document.querySelector("#player-score");
const computerScoreElement = document.querySelector("#computer-score");
const playerMoveElement = document.querySelector("#player-move");
const computerMoveElement = document.querySelector("#computer-move");
const messageElement = document.querySelector("#message");
const choiceButtons = document.querySelectorAll(".choice");
const resetButton = document.querySelector("#reset");
const cameraVideo = document.querySelector("#camera-video");
const cameraPlaceholder = document.querySelector("#camera-placeholder");
const cameraStatus = document.querySelector("#camera-status");
const startCameraButton = document.querySelector("#start-camera");
const stopCameraButton = document.querySelector("#stop-camera");

let playerScore = 0;
let computerScore = 0;
let gameOver = false;
let cameraStream;
let gestureRecognizer;
let animationFrame;
let cameraSession = 0;
let isStartingCamera = false;
let lastVideoTime = -1;
let candidateGesture;
let candidateSince = 0;
let gestureConsumed = false;
let neutralSince;

function playRound(playerChoice) {
  if (gameOver) return;

  const computerChoice = choices[Math.floor(Math.random() * choices.length)];
  playerMoveElement.textContent = playerChoice;
  computerMoveElement.textContent = computerChoice;

  if (playerChoice === computerChoice) {
    messageElement.textContent = "It's a tie. Try again!";
  } else if (
    (playerChoice === "rock" && computerChoice === "scissors") ||
    (playerChoice === "paper" && computerChoice === "rock") ||
    (playerChoice === "scissors" && computerChoice === "paper")
  ) {
    playerScore += 1;
    messageElement.textContent = "You win this round!";
  } else {
    computerScore += 1;
    messageElement.textContent = "Computer wins this round!";
  }

  playerScoreElement.textContent = playerScore;
  computerScoreElement.textContent = computerScore;

  if (playerScore === 5 || computerScore === 5) {
    gameOver = true;
    messageElement.textContent = playerScore === 5
      ? "You won the match! Play again?"
      : "Computer won the match. Play again?";
  }
}

function resetGame() {
  playerScore = 0;
  computerScore = 0;
  gameOver = false;
  playerScoreElement.textContent = "0";
  computerScoreElement.textContent = "0";
  playerMoveElement.textContent = "—";
  computerMoveElement.textContent = "—";
  messageElement.textContent = "Choose your move to start!";
  candidateGesture = undefined;
  candidateSince = 0;
  gestureConsumed = Boolean(cameraStream);
  neutralSince = undefined;
  if (cameraStream) {
    cameraStatus.textContent = "Hide your hand briefly, then show your next gesture.";
  }
}

function setCameraStatus(message) {
  cameraStatus.textContent = message;
}

function updateGesture(result, now) {
  const category = result.gestures?.[0]?.[0];
  const detectedMove = category && category.score >= 0.65
    ? gestureMoves[category.categoryName]
    : undefined;

  if (!detectedMove) {
    candidateGesture = undefined;
    candidateSince = 0;
    if (neutralSince === undefined) neutralSince = now;
    if (now - neutralSince >= 500) {
      gestureConsumed = false;
      setCameraStatus("Show a fist, an open palm, or two fingers to play.");
    }
    return;
  }

  neutralSince = undefined;
  if (gestureConsumed) {
    setCameraStatus("Gesture played. Hide your hand briefly before the next round.");
    return;
  }

  if (candidateGesture !== detectedMove) {
    candidateGesture = detectedMove;
    candidateSince = now;
    setCameraStatus(`Hold ${detectedMove} steady...`);
    return;
  }

  if (now - candidateSince < 700) return;

  gestureConsumed = true;
  if (gameOver) {
    setCameraStatus("Match over. Reset the game to play again.");
    return;
  }

  setCameraStatus(`Detected ${detectedMove}. Make another gesture after hiding your hand.`);
  playRound(detectedMove);
}

function detectGesture() {
  if (!gestureRecognizer || !cameraStream) return;
  if (cameraVideo.readyState >= 2 && cameraVideo.currentTime !== lastVideoTime) {
    lastVideoTime = cameraVideo.currentTime;
    const result = gestureRecognizer.recognizeForVideo(cameraVideo, performance.now());
    updateGesture(result, performance.now());
  }
  animationFrame = requestAnimationFrame(detectGesture);
}

async function startCamera() {
  if (isStartingCamera || cameraStream) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    setCameraStatus("Camera access requires a secure connection. Open this page on localhost or HTTPS.");
    return;
  }

  isStartingCamera = true;
  const session = ++cameraSession;
  startCameraButton.disabled = true;
  setCameraStatus("Requesting camera access...");

  let stream;
  let recognizer;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user" },
    });
    if (session !== cameraSession) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    cameraStream = stream;
    cameraVideo.srcObject = stream;
    cameraPlaceholder.hidden = true;
    stopCameraButton.hidden = false;
    await cameraVideo.play();

    setCameraStatus("Loading gesture recognition...");
    const { FilesetResolver, GestureRecognizer } = await import(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/vision_bundle.mjs"
    );
    if (session !== cameraSession) return;
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm",
    );
    if (session !== cameraSession) return;
    recognizer = await GestureRecognizer.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: 1,
    });

    if (session !== cameraSession) {
      recognizer.close();
      return;
    }

    gestureRecognizer = recognizer;
    lastVideoTime = -1;
    gestureConsumed = false;
    neutralSince = undefined;
    setCameraStatus("Camera ready. Show a fist, an open palm, or two fingers.");
    detectGesture();
  } catch (error) {
    if (recognizer) recognizer.close();
    if (session === cameraSession) {
      stopCamera();
      const message = error.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access and try again."
        : error.name === "NotFoundError"
          ? "No camera was found on this device."
          : "Could not start the camera or load gesture recognition. Check your connection and try again.";
      setCameraStatus(message);
    }
  } finally {
    if (session === cameraSession) {
      isStartingCamera = false;
      startCameraButton.disabled = false;
    }
  }
}

function stopCamera() {
  cameraSession += 1;
  isStartingCamera = false;
  cancelAnimationFrame(animationFrame);
  if (gestureRecognizer) {
    gestureRecognizer.close();
    gestureRecognizer = undefined;
  }
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = undefined;
  }
  cameraVideo.srcObject = null;
  cameraPlaceholder.hidden = false;
  stopCameraButton.hidden = true;
  startCameraButton.disabled = false;
  candidateGesture = undefined;
  candidateSince = 0;
  gestureConsumed = false;
  neutralSince = undefined;
  setCameraStatus("Camera stopped. Start it again whenever you want to play.");
}

choiceButtons.forEach((button) => {
  button.addEventListener("click", () => playRound(button.dataset.choice));
});

resetButton.addEventListener("click", resetGame);
startCameraButton.addEventListener("click", startCamera);
stopCameraButton.addEventListener("click", stopCamera);
