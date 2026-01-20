"""
AudioPen-style Voice Transcription & Rewriting API
FastAPI backend that transcribes audio and rewrites content using OpenAI
"""

from fastapi import FastAPI, File, UploadFile, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI
import os
import tempfile
from typing import Literal

app = FastAPI(title="AudioPen API")

# Enable CORS for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize OpenAI client
# Option 1: Use environment variable (recommended for production)
# client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))

# Option 2: Hardcode API key (quick testing only - NOT for production!)
client = OpenAI(api_key="sk-proj-your-api-key-here")  # Replace with your actual key

# Tone-specific rewriting prompts
TONE_PROMPTS = {
    "professional": """Rewrite the following transcript in a professional, formal business tone.
Remove filler words (um, uh, like, you know), improve clarity and structure, but preserve the original meaning.
Do not add new facts or information. Keep it concise and polished.""",
    
    "casual": """Rewrite the following transcript in a relaxed, conversational tone.
Remove filler words (um, uh, like, you know) but keep the friendly, approachable style.
Improve clarity while preserving the original meaning. Do not add new facts.""",
    
    "bullet_notes": """Convert the following transcript into clear, concise bullet points.
Remove filler words and extract the key points only. Structure as a bulleted list.
Do not add new information. Each bullet should be one clear idea.""",
    
    "email": """Rewrite the following transcript as a well-formatted professional email.
Remove filler words, add appropriate greeting and closing, improve structure.
Preserve the original meaning and intent. Do not add new facts.
Format with proper paragraphs and email etiquette.""",
    
    "brain_dump": """Transform the following brain dump transcript into structured, actionable insights.

Analyze the content and provide:

1. **SUMMARY** (2-3 sentences)
   - Capture the core essence of what was discussed

2. **KEY INSIGHTS** (3-5 bullet points)
   - Extract the most important ideas, themes, or realizations
   - Focus on "aha moments" and valuable thoughts

3. **ACTION ITEMS** (Checkboxes)
   - [ ] Identify specific tasks or next steps mentioned
   - [ ] Include any decisions that need to be made
   - [ ] Note follow-ups or things to remember

4. **QUESTIONS TO EXPLORE** (If applicable)
   - Open questions or areas needing more thought
   - Uncertainties or topics to research further

5. **PRIORITY LEVEL**
   - Quick assessment: High / Medium / Low urgency

Remove all filler words. Be clear and direct. Extract meaning even from rambling thoughts. 
Do not add information that wasn't mentioned. Focus on making scattered thoughts actionable.""",
    
    "study_buddy": """Transform this lecture/study session recording into comprehensive study notes.

Analyze the content and create:

1. 📚 **LECTURE SUMMARY** (3-4 sentences)
   - Main topic and key takeaway
   - Overall theme of the lecture/session

2. 🎯 **KEY CONCEPTS** (Bullet points)
   - Most important ideas and theories
   - Core principles explained
   - Formulas, equations, or frameworks mentioned

3. 📖 **DEFINITIONS** (If any technical terms mentioned)
   - Term: Clear, concise definition
   - Include examples if provided in lecture

4. 💡 **IMPORTANT POINTS**
   - Professor's emphasis: "This will be on the test"
   - Repeated information (likely important)
   - Examples and case studies discussed

5. ❓ **STUDY QUESTIONS** (Generate 3-5 quiz questions)
   - Test understanding of key concepts
   - Format: Q: Question / A: Answer
   - Mix of recall and application questions

6. 📝 **VOCABULARY/TERMS**
   - Technical terminology introduced
   - Names, dates, or specific references mentioned

7. 🔗 **REFERENCES MENTIONED** (If any)
   - Books, papers, articles cited
   - Suggested readings
   - Additional resources

8. ⚠️ **EXAM TOPICS FLAGGED**
   - Topics explicitly marked as test material
   - Areas to focus on for studying

9. 🤔 **AREAS NEEDING CLARIFICATION** (If applicable)
   - Concepts that seemed unclear or rushed
   - Topics to review or ask about

Remove all filler words. Structure for easy review and studying. 
Organize information logically by topic. Make it study-guide ready.
Do not add information that wasn't mentioned in the recording."""
}


@app.get("/")
async def root():
    """Health check endpoint"""
    return {"status": "running", "service": "AudioPen API"}


@app.post("/process")
async def process_audio(
    audio: UploadFile = File(...),
    tone: Literal["professional", "casual", "bullet_notes", "email", "brain_dump", "study_buddy"] = Form(...)
):
    """
    Process audio file: transcribe and rewrite based on selected tone
    
    Args:
        audio: Audio file (webm, mp3, wav, etc.)
        tone: Rewriting style (professional, casual, bullet_notes, email)
    
    Returns:
        JSON with transcript and rewritten final_text
    """
    
    # Validate audio file
    if not audio.filename:
        raise HTTPException(status_code=400, detail="No audio file provided")
    
    try:
        # Save uploaded audio to temporary file
        # OpenAI API requires a file object
        with tempfile.NamedTemporaryFile(delete=False, suffix=".webm") as temp_audio:
            content = await audio.read()
            temp_audio.write(content)
            temp_audio_path = temp_audio.name
        
        # Step 1: Transcribe audio using OpenAI Whisper
        with open(temp_audio_path, "rb") as audio_file:
            transcription = client.audio.transcriptions.create(
                model="gpt-4o-mini-transcribe",
                file=audio_file,
                response_format="text"
            )
        
        # Clean up temporary file
        os.unlink(temp_audio_path)
        
        # Handle empty transcription
        if not transcription or len(transcription.strip()) == 0:
            raise HTTPException(
                status_code=400, 
                detail="No speech detected in audio"
            )
        
        # Step 2: Rewrite transcript using selected tone
        rewritten_text = await rewrite_transcript(transcription, tone)
        
        return {
            "transcript": transcription.strip(),
            "final_text": rewritten_text.strip()
        }
    
    except Exception as e:
        # Clean up temp file if it exists
        if 'temp_audio_path' in locals() and os.path.exists(temp_audio_path):
            os.unlink(temp_audio_path)
        
        # Re-raise HTTP exceptions as-is
        if isinstance(e, HTTPException):
            raise e
        
        # Log and return generic error for unexpected issues
        print(f"Error processing audio: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Error processing audio: {str(e)}"
        )


@app.post("/rewrite")
async def rewrite_only(
    transcript: str = Form(...),
    tone: Literal["professional", "casual", "bullet_notes", "email", "brain_dump", "study_buddy"] = Form(...)
):
    """
    Rewrite existing transcript with a different tone
    Allows changing tone without re-uploading audio
    
    Args:
        transcript: Previously transcribed text
        tone: Desired rewriting style
    
    Returns:
        JSON with original transcript and new final_text
    """
    
    if not transcript or len(transcript.strip()) == 0:
        raise HTTPException(status_code=400, detail="Transcript is empty")
    
    try:
        rewritten_text = await rewrite_transcript(transcript, tone)
        
        return {
            "transcript": transcript.strip(),
            "final_text": rewritten_text.strip()
        }
    
    except Exception as e:
        print(f"Error rewriting transcript: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Error rewriting transcript: {str(e)}"
        )


async def rewrite_transcript(transcript: str, tone: str) -> str:
    """
    Use OpenAI to rewrite transcript based on tone
    
    Args:
        transcript: Original transcribed text
        tone: Selected tone/style
    
    Returns:
        Rewritten text
    """
    
    system_prompt = TONE_PROMPTS.get(tone, TONE_PROMPTS["professional"])
    
    response = client.chat.completions.create(
        model="gpt-4.1-mini",
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": transcript}
        ],
        temperature=0.7,
        max_tokens=2000
    )
    
    return response.choices[0].message.content


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)