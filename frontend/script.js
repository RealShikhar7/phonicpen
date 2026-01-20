/**
 * AudioPen Frontend - Voice Recording & Transcription
 * Handles audio recording, uploading, and display of results
 */

// Configuration
const API_URL = 'http://localhost:8000';
const MAX_RECORDING_TIME = 15 * 60; // 15 minutes in seconds
const WARNING_TIME = 14 * 60; // Show warning at 14 minutes

// State management
let mediaRecorder = null;
let audioChunks = [];
let selectedTone = 'professional';
let currentTranscript = '';
let recordingStartTime = null;
let timerInterval = null;
let recordingSeconds = 0;
let audioContext = null;
let analyser = null;
let dataArray = null;
let animationId = null;

// DOM elements
const recordBtn = document.getElementById('recordBtn');
const buttonLabel = document.getElementById('buttonLabel');
const status = document.getElementById('status');
const resultsDiv = document.getElementById('results');
const transcriptDiv = document.getElementById('transcript');
const outputDiv = document.getElementById('output');
const rewriteBtn = document.getElementById('rewriteBtn');
const toneButtons = document.querySelectorAll('.tone-btn');
const copyButtons = document.querySelectorAll('.copy-btn');
const timerDisplay = document.getElementById('timer');
const toggleTranscriptBtn = document.getElementById('toggleTranscript');
const soundwaveCanvas = document.getElementById('soundwaveCanvas');
const canvasCtx = soundwaveCanvas.getContext('2d');

/**
 * Initialize app on page load
 */
document.addEventListener('DOMContentLoaded', () => {
    // Check browser support for MediaRecorder
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showStatus('Your browser does not support audio recording', true);
        recordBtn.disabled = true;
        return;
    }

    // Set canvas size
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Set up event listeners
    recordBtn.addEventListener('click', handleRecordClick);
    rewriteBtn.addEventListener('click', handleRewriteClick);
    
    // Tone selection buttons
    toneButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            toneButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            selectedTone = btn.dataset.tone;
        });
    });

    // Copy buttons
    copyButtons.forEach(btn => {
        btn.addEventListener('click', handleCopy);
    });

    // Toggle transcript visibility
    toggleTranscriptBtn.addEventListener('click', toggleTranscript);
});

/**
 * Handle record button click - start or stop recording
 */
async function handleRecordClick() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
        // Stop recording
        mediaRecorder.stop();
    } else {
        // Start recording
        await startRecording();
    }
}

/**
 * Start audio recording using MediaRecorder API
 */
async function startRecording() {
    try {
        // Request microphone access
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        
        // Create MediaRecorder instance
        // Use webm format for broad browser support
        mediaRecorder = new MediaRecorder(stream, {
            mimeType: 'audio/webm'
        });
        
        audioChunks = [];
        recordingStartTime = Date.now();
        recordingSeconds = 0;
        
        // Start the timer
        startTimer();
        
        // Collect audio data chunks
        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                audioChunks.push(event.data);
            }
        };
        
        // Handle recording stop
        mediaRecorder.onstop = async () => {
            // Stop timer
            stopTimer();
            
            // Stop all tracks to release microphone
            stream.getTracks().forEach(track => track.stop());
            
            // Create audio blob from chunks
            const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
            
            // Send to backend for processing
            await processAudio(audioBlob);
        };
        
        // Start recording
        mediaRecorder.start();
        
        // Show soundwave animation
        soundwaveContainer.classList.add('active');
        
        // Update UI
        recordBtn.textContent = '⏹️';
        recordBtn.className = 'recording';
        buttonLabel.textContent = 'Recording... Click to stop';
        timerDisplay.classList.add('recording');
        showStatus('🎙️ Recording in progress...');
        
    } catch (error) {
        console.error('Error accessing microphone:', error);
        showStatus('Could not access microphone. Please check permissions.', true);
    }
}

/**
 * Send audio to backend for transcription and rewriting
 */
async function processAudio(audioBlob) {
    // Update UI to processing state
    recordBtn.className = 'processing';
    recordBtn.textContent = '⏳';
    recordBtn.disabled = true;
    buttonLabel.textContent = 'Processing your recording...';
    timerDisplay.classList.remove('recording', 'warning');
    showStatus('✨ Transcribing and rewriting...');
    
    try {
        // Create FormData with audio file and selected tone
        const formData = new FormData();
        formData.append('audio', audioBlob, 'recording.webm');
        formData.append('tone', selectedTone);
        
        // Send to backend
        const response = await fetch(`${API_URL}/process`, {
            method: 'POST',
            body: formData
        });
        
        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.detail || 'Processing failed');
        }
        
        const data = await response.json();
        
        // Store transcript for potential rewrites
        currentTranscript = data.transcript;
        
        // Display results
        displayResults(data.transcript, data.final_text);
        showStatus('✓ Complete! Your audio has been transcribed and rewritten.');
        
    } catch (error) {
        console.error('Error processing audio:', error);
        showStatus(`Error: ${error.message}`, true);
    } finally {
        // Reset button and timer
        recordBtn.className = 'ready';
        recordBtn.textContent = '🎙️';
        recordBtn.disabled = false;
        buttonLabel.textContent = 'Click to start recording';
        resetTimer();
    }
}

/**
 * Rewrite existing transcript with a different tone
 */
async function handleRewriteClick() {
    if (!currentTranscript) {
        showStatus('No transcript available to rewrite', true);
        return;
    }
    
    // Update UI
    rewriteBtn.disabled = true;
    rewriteBtn.innerHTML = 'Rewriting... <span class="loader"></span>';
    showStatus('🔄 Rewriting with new tone...');
    
    try {
        // Create FormData with transcript and new tone
        const formData = new FormData();
        formData.append('transcript', currentTranscript);
        formData.append('tone', selectedTone);
        
        // Send to backend
        const response = await fetch(`${API_URL}/rewrite`, {
            method: 'POST',
            body: formData
        });
        
        if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.detail || 'Rewrite failed');
        }
        
        const data = await response.json();
        
        // Update only the output section
        outputDiv.textContent = data.final_text;
        
        // Update styling based on tone
        outputDiv.classList.remove('brain-dump', 'study-buddy');
        if (selectedTone === 'brain_dump') {
            outputDiv.classList.add('brain-dump');
        } else if (selectedTone === 'study_buddy') {
            outputDiv.classList.add('study-buddy');
        }
        
        showStatus('✓ Rewrite complete!');
        
    } catch (error) {
        console.error('Error rewriting:', error);
        showStatus(`Error: ${error.message}`, true);
    } finally {
        // Reset button
        rewriteBtn.disabled = false;
        rewriteBtn.textContent = 'Rewrite with New Tone';
    }
}

/**
 * Display transcription and rewritten results
 */
function displayResults(transcript, finalText) {
    transcriptDiv.textContent = transcript;
    outputDiv.textContent = finalText;
    
    // Add special styling based on tone
    outputDiv.classList.remove('brain-dump', 'study-buddy');
    if (selectedTone === 'brain_dump') {
        outputDiv.classList.add('brain-dump');
    } else if (selectedTone === 'study_buddy') {
        outputDiv.classList.add('study-buddy');
    }
    
    resultsDiv.classList.add('visible');
    
    // Reset transcript visibility to shown
    transcriptDiv.classList.remove('hidden');
    toggleTranscriptBtn.textContent = 'Hide';
    
    // Scroll to results
    resultsDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/**
 * Toggle transcript visibility
 */
function toggleTranscript() {
    const isHidden = transcriptDiv.classList.contains('hidden');
    
    if (isHidden) {
        transcriptDiv.classList.remove('hidden');
        toggleTranscriptBtn.textContent = 'Hide';
    } else {
        transcriptDiv.classList.add('hidden');
        toggleTranscriptBtn.textContent = 'Show';
    }
}

/**
 * Copy text to clipboard
 */
async function handleCopy(event) {
    const button = event.target;
    const targetType = button.dataset.copy;
    
    // Get text to copy
    const textToCopy = targetType === 'transcript' 
        ? transcriptDiv.textContent 
        : outputDiv.textContent;
    
    try {
        await navigator.clipboard.writeText(textToCopy);
        
        // Visual feedback
        const originalText = button.textContent;
        button.textContent = 'Copied!';
        button.classList.add('copied');
        
        setTimeout(() => {
            button.textContent = originalText;
            button.classList.remove('copied');
        }, 2000);
        
    } catch (error) {
        console.error('Failed to copy:', error);
        showStatus('Failed to copy to clipboard', true);
    }
}

/**
 * Display status message to user
 */
function showStatus(message, isError = false) {
    status.textContent = message;
    status.className = isError ? 'status error' : 'status';
}

/**
 * Start the recording timer
 */
function startTimer() {
    timerInterval = setInterval(() => {
        recordingSeconds++;
        updateTimerDisplay();
        
        // Calculate remaining time
        const remainingSeconds = MAX_RECORDING_TIME - recordingSeconds;
        
        // Check if we've reached the warning time (1 minute left)
        if (remainingSeconds === 60) {
            timerDisplay.classList.add('warning');
            showStatus('⚠️ 1 minute remaining!');
        }
        
        // Auto-stop at 15 minutes (0 seconds remaining)
        if (recordingSeconds >= MAX_RECORDING_TIME) {
            showStatus('⏱️ Time\'s up! Processing your recording...');
            if (mediaRecorder && mediaRecorder.state === 'recording') {
                mediaRecorder.stop();
            }
        }
    }, 1000);
}

/**
 * Stop the recording timer
 */
function stopTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

/**
 * Reset the timer to 15:00
 */
function resetTimer() {
    stopTimer();
    recordingSeconds = 0;
    updateTimerDisplay();
    timerDisplay.classList.remove('recording', 'warning');
}

/**
 * Update the timer display with remaining time (counting down)
 */
function updateTimerDisplay() {
    const remainingSeconds = MAX_RECORDING_TIME - recordingSeconds;
    const minutes = Math.floor(remainingSeconds / 60);
    const seconds = remainingSeconds % 60;
    timerDisplay.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Resize canvas to match container
 */
function resizeCanvas() {
    const container = soundwaveCanvas.parentElement;
    soundwaveCanvas.width = container.clientWidth;
    soundwaveCanvas.height = 120;
}

/**
 * Draw animated soundwave visualization
 */
function drawSoundwave() {
    if (!analyser || !dataArray) return;
    
    animationId = requestAnimationFrame(drawSoundwave);
    
    analyser.getByteFrequencyData(dataArray);
    
    const width = soundwaveCanvas.width;
    const height = soundwaveCanvas.height;
    const centerY = height / 2;
    
    // Clear canvas
    canvasCtx.clearRect(0, 0, width, height);
    
    // Create gradient for the wave
    const gradient = canvasCtx.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, 'rgba(102, 126, 234, 0.3)');
    gradient.addColorStop(0.3, 'rgba(59, 130, 246, 0.8)');
    gradient.addColorStop(0.5, 'rgba(14, 165, 233, 1)');
    gradient.addColorStop(0.7, 'rgba(59, 130, 246, 0.8)');
    gradient.addColorStop(1, 'rgba(102, 126, 234, 0.3)');
    
    // Draw multiple wave layers for depth
    const layers = 3;
    
    for (let layer = 0; layer < layers; layer++) {
        canvasCtx.beginPath();
        
        const opacity = 1 - (layer * 0.3);
        const amplitude = (50 + layer * 15);
        const frequency = 0.015 - (layer * 0.003);
        
        // Create smooth wave using audio data
        for (let x = 0; x < width; x++) {
            const dataIndex = Math.floor((x / width) * dataArray.length);
            const audioValue = dataArray[dataIndex] / 255;
            
            // Create flowing sine wave modulated by audio
            const time = Date.now() / 1000;
            const wave1 = Math.sin(x * frequency + time * 2 + layer);
            const wave2 = Math.sin(x * frequency * 1.5 - time * 1.5 + layer);
            const wave3 = Math.sin(x * frequency * 0.5 + time + layer);
            
            // Combine waves and modulate with audio
            const combinedWave = (wave1 + wave2 * 0.5 + wave3 * 0.3) / 2.3;
            const y = centerY + (combinedWave * amplitude * (0.3 + audioValue * 0.7));
            
            if (x === 0) {
                canvasCtx.moveTo(x, y);
            } else {
                canvasCtx.lineTo(x, y);
            }
        }
        
        // Style the wave
        canvasCtx.strokeStyle = gradient;
        canvasCtx.lineWidth = 2 + (layers - layer);
        canvasCtx.globalAlpha = opacity;
        canvasCtx.stroke();
        
        // Add glow effect
        canvasCtx.shadowBlur = 15;
        canvasCtx.shadowColor = 'rgba(59, 130, 246, 0.5)';
        canvasCtx.stroke();
        canvasCtx.shadowBlur = 0;
    }
    
    canvasCtx.globalAlpha = 1;
}

/**
 * Stop soundwave visualization
 */
function stopSoundwave() {
    if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
    }
    soundwaveCanvas.classList.remove('active');
    
    // Clear canvas
    const width = soundwaveCanvas.width;
    const height = soundwaveCanvas.height;
    canvasCtx.clearRect(0, 0, width, height);
}