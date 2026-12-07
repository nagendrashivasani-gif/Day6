const choices = ["rock", "paper", "scissors"];
const gestureMoves = {
  Closed_Fist: "rock",
  Open_Palm: "paper",
  Victory: "scissors",
};
const GESTURE_HOLD_MS = 250;
const GESTURE_RELEASE_MS = 180;
const GESTURE_CONFIDENCE = 0.5;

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
  if (cameraStatus.textContent !== message) {
    cameraStatus.textContent = message;
  }
}

function updateGesture(result, now) {
  const category = result.gestures?.[0]?.[0];
  const detectedMove = category && category.score >= GESTURE_CONFIDENCE
    ? gestureMoves[category.categoryName]
    : undefined;

  if (!detectedMove) {
    candidateGesture = undefined;
    candidateSince = 0;
    if (neutralSince === undefined) neutralSince = now;
    if (now - neutralSince >= GESTURE_RELEASE_MS) {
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

  if (now - candidateSince < GESTURE_HOLD_MS) return;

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
  try {
    if (cameraVideo.readyState >= 2 && cameraVideo.currentTime !== lastVideoTime) {
      lastVideoTime = cameraVideo.currentTime;
      const now = performance.now();
      const result = gestureRecognizer.recognizeForVideo(cameraVideo, now);
      updateGesture(result, now);
    }
    animationFrame = requestAnimationFrame(detectGesture);
  } catch (error) {
    console.error("Hand gesture detection failed:", error);
    stopCamera();
    setCameraStatus("Gesture detection stopped unexpectedly. Restart the camera to try again.");
  }
}

async function startCamera() {
  if (isStartingCamera || cameraStream) return;
  if (!window.isSecureContext) {
    setCameraStatus("Camera access needs a secure page. Open this game from localhost or an HTTPS address.");
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    setCameraStatus("This browser does not provide camera access. Try the latest Chrome, Edge, or Firefox.");
    return;
  }

  isStartingCamera = true;
  const session = ++cameraSession;
  startCameraButton.disabled = true;
  setCameraStatus("Requesting camera access...");

  let stream;
  let recognizer;
  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 24, max: 30 },
        },
      });
    } catch (error) {
      if (error.name !== "OverconstrainedError" && error.name !== "ConstraintNotSatisfiedError") {
        throw error;
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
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
    const recognizerOptions = {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
      },
      runningMode: "VIDEO",
      numHands: 1,
    };
    try {
      recognizer = await GestureRecognizer.createFromOptions(vision, {
        ...recognizerOptions,
        baseOptions: { ...recognizerOptions.baseOptions, delegate: "GPU" },
      });
    } catch (gpuError) {
      console.warn("GPU gesture recognition unavailable; retrying with CPU:", gpuError);
      recognizer = await GestureRecognizer.createFromOptions(vision, {
        ...recognizerOptions,
        baseOptions: { ...recognizerOptions.baseOptions, delegate: "CPU" },
      });
    }

    if (session !== cameraSession) {
      recognizer.close();
      return;
    }

    gestureRecognizer = recognizer;
    lastVideoTime = -1;
    gestureConsumed = false;
    neutralSince = undefined;
    setCameraStatus("Camera ready. Show a fist, an open palm, or two fingers.");
    cameraStream.getVideoTracks()[0]?.addEventListener("ended", () => {
      if (!cameraStream) return;
      stopCamera();
      setCameraStatus("Camera disconnected. Reconnect it and start the camera again.");
    }, { once: true });
    detectGesture();
  } catch (error) {
    if (recognizer) recognizer.close();
    if (session === cameraSession) {
      stopCamera();
      setCameraStatus(getCameraErrorMessage(error));
    }
  } finally {
    if (session === cameraSession) {
      isStartingCamera = false;
      startCameraButton.disabled = false;
    }
  }
}

function getCameraErrorMessage(error) {
  if (error.name === "NotAllowedError" || error.name === "SecurityError") {
    return "Camera permission is blocked. Allow camera access for this site in your browser's address-bar/site settings, then try again.";
  }
  if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
    return "No camera was found. Connect a camera and try again.";
  }
  if (error.name === "NotReadableError" || error.name === "TrackStartError") {
    return "The camera is busy or unavailable. Close other apps using it and try again.";
  }
  if (error.name === "AbortError") {
    return "The camera could not start. Check that it is connected, then try again.";
  }
  return `Could not start gesture recognition: ${error.message || "check your connection and try again."}`;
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
