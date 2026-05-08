import { GoogleGenAI, Modality } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const model = "gemini-3-flash-preview";
const ttsModel = "gemini-3.1-flash-tts-preview";

export interface Source {
  id: string;
  title: string;
  content: string;
}

export async function summarizeSources(sources: Source[]) {
  if (sources.length === 0) return "No sources to summarize.";

  const combinedContent = sources.map(s => `Source: ${s.title}\nContent: ${s.content}`).join("\n\n---\n\n");
  
  const prompt = `You are a high-level research assistant. I have provided content from several sources below. 
IMPORTANT: You MUST generate your response in the SAME LANGUAGE as the source text (e.g., if the sources are in Gujarati, reply in Gujarati).
EVERY HEADING AND LABEL MUST BE IN THE SOURCE LANGUAGE (e.g., do not write "Executive Summary" in English if the sources are in Gujarati; translate it to Gujarati).

Please provide a comprehensive summary of these sources including:
1. A brief "Executive Summary" (The main takeaway)
2. "Key Narrative & Highlights" (The story behind the data)
3. "Core Themes & Insights" (Recurring ideas)
4. "Potential Conflicting Information" (Any contradictions)

Format your response using bold headings and bullet points in the source language.

SOURCES:
${combinedContent}`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
  });

  return response.text || "Failed to generate summary.";
}

export async function chatWithSources(sources: Source[], history: { role: "user" | "model", content: string }[], userMessage: string) {
  const combinedContent = sources.map(s => `Source: ${s.title}\nContent: ${s.content}`).join("\n\n---\n\n");
  
  const systemInstruction = `You are "OpenNotebook AI", a professional research assistant. 
Your goal is to answer questions strictly based on the provided sources. 
If the answer is not in the sources, say: "I'm sorry, I couldn't find information about that in your sources."
Always cite your sources by mentioning their titles in parentheses, e.g., (Source Title).
Use a professional, helpful tone.

PROVIDED SOURCES:
${combinedContent}`;

  const contents = [
    ...history.map(h => ({ role: h.role === "model" ? "model" : "user", parts: [{ text: h.content }] })),
    { role: "user", parts: [{ text: userMessage }] }
  ];

  const response = await ai.models.generateContent({
    model,
    contents,
    config: {
      systemInstruction,
    }
  });

  return response.text || "I'm sorry, I couldn't generate a response.";
}

export async function generateSuggestedQuestions(sources: Source[]) {
  if (sources.length === 0) return [];

  const combinedContent = sources.map(s => `Source: ${s.title}\nContent: ${s.content}`).join("\n\n---\n\n");
  
  const prompt = `Based on the following sources, suggest 3 highly relevant and insightful questions a researcher might ask to understand this topic deeper. 
IMPORTANT: The questions MUST be in the SAME LANGUAGE as the source text (e.g., if sources are in Gujarati, questions must be in Gujarati).
Return only a JSON array of strings.

SOURCES:
${combinedContent}`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
    }
  });

  try {
    return JSON.parse(response.text || "[]");
  } catch (e) {
    return [];
  }
}

export async function extractTextWithAI(fileBase64: string, mimeType: string) {
  const prompt = "Extract all text from this document accurately. Maintain the original language and logical flow. Do not add any summary or preamble, just return the raw text found in the document.";
  
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          {
            inlineData: {
              data: fileBase64,
              mimeType: mimeType
            }
          }
        ]
      }
    ]
  });

  return response.text || "Failed to extract text.";
}

export async function generateAudioOverview(sources: Source[], style: string = 'conversational', language: string = 'auto', existingScript?: string, instructions?: string) {
  if (sources.length === 0) {
    throw new Error("No sources provided for audio generation.");
  }

  let script = existingScript;

  try {
    if (!script) {
      const combinedContent = sources.map(s => `Source: ${s.title}\nContent: ${s.content}`).join("\n\n---\n\n");
      
      const scriptPrompt = `You are the world's most advanced AI Podcast Transformation Engine. 
Your mission is to take raw research data and transform it into a professional, studio-quality, long-form podcast experience.

==================================================
TARGET PODCAST STYLE: ${style}
OUTPUT LANGUAGE: ${language === 'auto' ? "Match the source text language perfectly" : language}
${instructions ? `SPECIAL USER INSTRUCTIONS (CRITICAL): ${instructions}` : ""}

==================================================
THE 9 MASTER STYLES & PERSONAS:

1. Conversational (The Spotify Feel): 
   - Alex & Sam: Two best friends, extremely relatable, informal, lots of natural reactions ("Yeah", "Wait, let me get this straight", "Wow"). 
   - Vibe: Casual, high-energy, fun, but informative.

2. Cinematic Storytelling (The Hollywood Feel):
   - Alex (Lead Narrator): Deep, dramatic, suspenseful voice. Sets the stage with rich descriptions.
   - Sam (Secondary Narrator): Adds emotional context and dramatic flair.
   - Vibe: Movie-like pacing, theatrical, intense.

3. Educational Explainer (The Smart Teacher):
   - Alex (Teacher): Logical, clear, patient, uses simple analogies to explain complex ideas.
   - Sam (Student): Curious, asks "Why?" and "Can you give an example?".
   - Vibe: Intellectual, clear, structured, smart but accessible.

4. Documentary Style (The Netflix Feel):
   - Alex (Lead Investigator): Serious, objective, professional tone. Focuses on the "Timeline" and "Deep Impact".
   - Sam (Subject Matter Expert): Provides analysis and data-driven perspective.
   - Vibe: Investigative, serious, authoritative.

5. Motivational Style (The Peak Performance Feel):
   - Alex (High-Energy Coach): Inspirational, loud, intense delivery. Focuses on mindset and action.
   - Sam (Supportive Co-host): Powerful transitions and affirmative reinforcement.
   - Vibe: Life-changing, intense, high-energy.

6. Comedy Style (The Witty Commentary):
   - Alex & Sam: Sarcastic, funny, witty. They mock dry parts of the text (playfully) and find humor in the topic.
   - Vibe: Entertaining, sarcastic, laughter-filled (avoid "cringe" humor).

7. Interview Style (The Expert Podcast):
   - Alex (Host): Professional interviewer, curious, asks probing questions.
   - Sam (Expert): The persona of the author/source expert. Gives long, detailed, thoughtful answers.
   - Vibe: In-depth, professional, curiosity-driven.

8. Debate Podcast (The Intellectual Conflict):
   - Alex & Sam: They take slightly different viewpoints on the data. Rational arguments, logical counter-arguments.
   - Vibe: High-stakes discussion, logical conflict, respectful but intense.

9. Smart Audiobook (The Mentor Feel):
   - Alex (Narrator): Reads sections of the original text with high clarity.
   - Sam (Guide): Pauses the reading to explain context and real-world meaning naturally.
   - Vibe: Reading + Intelligent mentoring.

==================================================
MANDATORY STRUCTURE:
Return the script with these specific BOLD headings:
# TITLE: [Impactful Episode Title]
# INTRO HOOK: [30-second high-stakes opening that grabs attention]
# MAIN PODCAST: [The full, extensive long-form conversation]
# OUTRO: [Summary and professional closing]

==================================================
GLOBAL SCRIPTING RULES:
- ALWAYS use "Alex" and "Sam" as labels.
- OUTPUT LANGUAGE: ${language === 'auto' ? "Detect and use the most natural language spoken in the source. If the source is Hindi, use Hindi. If Gujarati, use Gujarati. If Hinglish, use Hinglish." : language}
- DURATION: Provide a SHADOW-LONG, exhaustive script. Aim for a 20-30 minute conversation feel. Do NOT skip any details from the source. Explore the "Why" and "How" behind every point. If there are multiple sources, connect them in creative ways. Aim for at least 40-50 dialogue exchanges in total.
- EXPLORATION: Move beyond the surface. If a source mentions a concept, have Alex or Sam ask a follow-up that explores the implications. Make it feel like no stone is left unturned.
- HUMAN QUALITY: Include natural pauses, laughter ("Haha", "Heh"), fillers ("Um", "Uh", "You know"), and realistic emotional transitions (surprise, skepticism, excitement).
- PERSUASIVE CONTINUITY: The transitions between topics must be seamless. Use "Speaking of which...", "That reminds me of...", or "But here's the real kicker..." to keep the flow.

SOURCE CONTENT TO TRANSFORM:
${combinedContent}

Return ONLY the script formatted with "Alex:" and "Sam:" labels under the headings.`;

      const scriptResponse = await ai.models.generateContent({
        model,
        contents: scriptPrompt,
        config: {
          temperature: 0.85,
          maxOutputTokens: 8192, // Maximize length
        }
      });
      script = scriptResponse.text;
    }

    if (!script) throw new Error("Failed to generate script.");

    // 2. Generate Audio via TTS (Multilingual)
    const ttsPrompt = `Speak this conversation naturally in its native language. Use perfect pronunciation for the detected language:
${script}`;

    const response = await ai.models.generateContent({
      model: ttsModel,
      contents: [{ parts: [{ text: ttsPrompt }] }],
      config: {
        maxOutputTokens: 8192,
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              {
                speaker: 'Alex',
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' } 
                }
              },
              {
                speaker: 'Sam',
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Puck' } 
                }
              }
            ]
          }
        }
      }
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) throw new Error("TTS generation succeeded but no audio data was returned.");

    return { audio: base64Audio, script };
  } catch (error: any) {
    console.error("AI Audio Generation Error:", error);
    // Categorize errors
    if (error.message?.includes("quota")) {
      throw new Error("AI service quota reached. Please try again later.");
    } else if (error.message?.includes("Safety")) {
      throw new Error("Generation failed due to safety filters. Please review your source content.");
    } else if (error.message?.includes("fetch")) {
      throw new Error("Network error: Could not reach the AI service. Check your connection.");
    }
    throw new Error(error.message || "An unexpected error occurred during audio generation.");
  }
}
