import { useState, useEffect } from 'react';
import { 
  Plus, 
  Book, 
  FileText, 
  MessageSquare, 
  ChevronRight, 
  MoreVertical, 
  Trash2, 
  LogOut, 
  Search,
  Settings,
  X,
  Send,
  Loader2,
  Sparkles,
  Paperclip,
  Headphones,
  StopCircle,
  Download,
  Play,
  Pause,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { 
  auth, 
  db, 
  googleProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  collection, 
  addDoc, 
  query, 
  where, 
  getDocs,
  writeBatch,
  onSnapshot, 
  doc, 
  deleteDoc, 
  updateDoc,
  serverTimestamp,
  Timestamp,
  User,
  OperationType,
  handleFirestoreError
} from '@/src/lib/firebase';
import { 
  summarizeSources, 
  chatWithSources, 
  generateSuggestedQuestions,
  generateAudioOverview,
  Source as AISource
} from '@/src/services/aiService';
import { extractTextFromFile } from '@/src/lib/fileParser';

// --- Types ---
interface Notebook {
  id: string;
  title: string;
  userId: string;
  summary?: string;
  suggestedQuestions?: string[];
  podcastScript?: string;
  createdAt: Timestamp;
}

interface Source {
  id: string;
  notebookId: string;
  userId: string;
  title: string;
  content: string;
  type: 'file' | 'link' | 'text';
  createdAt: Timestamp;
}

interface Note {
  id: string;
  notebookId: string;
  userId: string;
  content: string;
  createdAt: Timestamp;
}

interface ChatMessage {
  role: 'user' | 'model';
  content: string;
}

interface Chat {
  id: string;
  notebookId: string;
  userId: string;
  messages: ChatMessage[];
  createdAt: Timestamp;
}

interface Podcast {
  id: string;
  notebookId: string;
  userId: string;
  audioBase64?: string;
  isChunked?: boolean;
  script?: string;
  createdAt: Timestamp;
}

// --- Components ---

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [activeNotebook, setActiveNotebook] = useState<Notebook | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [podcasts, setPodcasts] = useState<Podcast[]>([]);
  const [activeChat, setActiveChat] = useState<Chat | null>(null);
  
  const [activeTab, setActiveTab] = useState<'guide' | 'sources' | 'podcasts'>('guide');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isAddingSource, setIsAddingSource] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [newSourceTitle, setNewSourceTitle] = useState('');
  const [newSourceContent, setNewSourceContent] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);
  const [isFirestoreQuotaExhausted, setIsFirestoreQuotaExhausted] = useState(false);
  
  const [audioContext, setAudioContext] = useState<AudioContext | null>(null);
  const [audioElement, setAudioElement] = useState<HTMLAudioElement | null>(null);
  const [bassFilter, setBassFilter] = useState<BiquadFilterNode | null>(null);
  const [bassLevel, setBassLevel] = useState(8);
  const [activePodcastId, setActivePodcastId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [podcastInstructions, setPodcastInstructions] = useState('');
  const [podcastStyle, setPodcastStyle] = useState('conversational');
  const [podcastLanguage, setPodcastLanguage] = useState('auto');

  const LANGUAGES = [
    { id: 'auto', label: 'Same as Source' },
    { id: 'hindi', label: 'Hindi' },
    { id: 'english', label: 'English' },
    { id: 'gujarati', label: 'Gujarati' },
    { id: 'marathi', label: 'Marathi' },
    { id: 'hinglish', label: 'Hinglish (Hindi-English mix)' },
  ];

  const PODCAST_STYLES = [
    { id: 'conversational', label: 'Conversational', description: '2 hosts friendly, natural discussion (Spotify style)' },
    { id: 'storytelling', label: 'Cinematic Storytelling', description: 'Drama, suspense, and emotional Hollywood feel' },
    { id: 'educational', label: 'Educational Explainer', description: 'Smart teacher & curious student simple logic' },
    { id: 'documentary', label: 'Documentary', description: 'Professional investigator deep dive (Netflix feel)' },
    { id: 'motivational', label: 'Motivational', description: 'High-energy coaching and actionable mindset' },
    { id: 'comedy', label: 'Comedy', description: 'Witty, sarcastic, and funny social commentary' },
    { id: 'interview', label: 'Interview', description: 'Host interviewing the Author/Expert' },
    { id: 'debate', label: 'Debate', description: 'Rational arguments and intellectual conflict' },
    { id: 'audiobook', label: 'Smart Audiobook', description: 'Narrator reads + Meta-guide explains' },
  ];

  const MOOD_PRESETS = [
    { label: 'Deep Analysis', icon: '🧠', instruction: 'Focus on complex nuances and hidden connections.' },
    { label: 'Gen Z Vibes', icon: '✨', instruction: 'Energetic, slang-friendly, fast-paced, relatable.' },
    { label: 'Kids Friendly', icon: '🎈', instruction: 'Extremely simple language, fun analogies, high wonder.' },
    { label: 'Mystery/Suspense', icon: '🕵️', instruction: 'Dark, mysterious, dramatic pauses, intriguing tone.' },
    { label: 'Silicon Valley', icon: '🚀', instruction: 'Tech-focused, growth-mindset, disruptive outlook.' },
  ];

  const [chatInput, setChatInput] = useState('');
  const [summary, setSummary] = useState<string | null>(null);
  const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>([]);
  const chatEndRef = useState<HTMLDivElement | null>(null);

  // Auto-scroll to bottom of chat
  useEffect(() => {
    if (activeChat) {
      const chatContainer = document.getElementById('chat-container');
      if (chatContainer) {
        chatContainer.scrollTo({ top: chatContainer.scrollHeight, behavior: 'smooth' });
      }
    }
  }, [activeChat?.messages]);
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Notebooks Listener
  useEffect(() => {
    if (!user) {
      setNotebooks([]);
      return;
    }
    const q = query(collection(db, 'notebooks'), where('userId', '==', user.uid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Notebook));
      const sorted = data.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
      setNotebooks(sorted);
      
      // Update active notebook if it exists in the list to keep it fresh
      // But only if the ID matches and the data has actually changed conceptually to reduce re-renders
      if (activeNotebook) {
        const updated = sorted.find(n => n.id === activeNotebook.id);
        if (updated && JSON.stringify(updated) !== JSON.stringify(activeNotebook)) {
          setActiveNotebook(updated);
        }
      }
    }, (err) => {
      console.warn("Notebooks listener error:", err.message);
      if (err.code !== 'resource-exhausted') {
        handleFirestoreError(err, OperationType.LIST, 'notebooks');
      }
    });
    return () => unsubscribe();
  }, [user, activeNotebook?.id]);

  // Active Notebook Listener (Sources, Notes, Chats)
  useEffect(() => {
    if (!activeNotebook || !user) {
      setSources([]);
      setNotes([]);
      setChats([]);
      setSummary(null);
      setSuggestedQuestions([]);
      return;
    }

    const sQ = query(collection(db, `notebooks/${activeNotebook.id}/sources`), where('userId', '==', user.uid));
    const sUnsub = onSnapshot(sQ, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Source));
      setSources(data);
    }, (err) => console.warn("Sources listener error:", err.message));

    const nQ = query(collection(db, `notebooks/${activeNotebook.id}/notes`), where('userId', '==', user.uid));
    const nUnsub = onSnapshot(nQ, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Note));
      setNotes(data);
    }, (err) => console.warn("Notes listener error:", err.message));

    const cQ = query(collection(db, `notebooks/${activeNotebook.id}/chats`), where('userId', '==', user.uid));
    const cUnsub = onSnapshot(cQ, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Chat));
      setChats(data);
      if (data.length > 0 && !activeChat) {
        setActiveChat(data[0]);
      }
    }, (err) => console.warn("Chats listener error:", err.message));

    const pQ = query(collection(db, `notebooks/${activeNotebook.id}/podcasts`), where('userId', '==', user.uid));
    const pUnsub = onSnapshot(pQ, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Podcast));
      setPodcasts(data.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)));
    }, (err) => console.warn("Podcasts listener error:", err.message));

    return () => {
      sUnsub();
      nUnsub();
      cUnsub();
      pUnsub();
    };
  }, [activeNotebook?.id, user]);

  // Auto-generate summary and questions when sources change OR load from notebook
  useEffect(() => {
    if (sources.length > 0 && activeNotebook) {
      // Sync local summary/questions with notebook data if they exist
      if (activeNotebook.summary && summary !== activeNotebook.summary) {
        setSummary(activeNotebook.summary);
        setSuggestedQuestions(activeNotebook.suggestedQuestions || []);
        setInsightError(null);
      }

      // If both are null, it means we need to generate (either first time or after source update)
      if (!summary && !activeNotebook.summary && !isGenerating && !insightError) {
        const loadInsights = async () => {
          setIsGenerating(true);
          try {
            const aiSources: AISource[] = sources.map(s => ({ id: s.id, title: s.title, content: s.content }));
            const [s, q] = await Promise.all([
              summarizeSources(aiSources),
              generateSuggestedQuestions(aiSources)
            ]);
            setSummary(s);
            setSuggestedQuestions(q);
            setInsightError(null);
            
            // Save to Firestore
            try {
              await updateDoc(doc(db, 'notebooks', activeNotebook.id), {
                summary: s,
                suggestedQuestions: q
              });
            } catch (err: any) {
              console.warn("Failed to write summary to doc (quota?):", err);
              if (err.code === 'resource-exhausted' || err.message?.includes('exhausted')) {
                setIsFirestoreQuotaExhausted(true);
              }
            }
          } catch (error: any) {
            console.error("AI Insight Error:", error);
            if (error.message?.includes('429') || error.message?.includes('quota')) {
              setInsightError("Gemini API daily limit reached. Automatic insights paused.");
            } else {
              setInsightError("Generation paused due to an error.");
            }
          } finally {
            setIsGenerating(false);
          }
        };
        loadInsights();
      }
    }
  }, [sources.length, activeNotebook?.id, summary === null, isGenerating, insightError]);

  // Actions
  const handleLogin = () => signInWithPopup(auth, googleProvider);
  const handleLogout = () => signOut(auth);

  const createNotebook = async () => {
    if (!user) return;
    try {
      const title = `Notebook ${notebooks.length + 1}`;
      await addDoc(collection(db, 'notebooks'), {
        title,
        userId: user.uid,
        createdAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notebooks');
    }
  };

  const deleteNotebook = async (id: string) => {
    if (!confirm('Are you sure you want to delete this notebook and all its data?')) return;
    try {
      await deleteDoc(doc(db, 'notebooks', id));
      if (activeNotebook?.id === id) setActiveNotebook(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notebooks/${id}`);
    }
  };

  const addSource = async () => {
    if (!activeNotebook || !user || !newSourceTitle || !newSourceContent) return;
    try {
      await addDoc(collection(db, `notebooks/${activeNotebook.id}/sources`), {
        notebookId: activeNotebook.id,
        userId: user.uid,
        title: newSourceTitle,
        content: newSourceContent,
        type: 'text',
        createdAt: serverTimestamp()
      });
      setIsAddingSource(false);
      setNewSourceTitle('');
      setNewSourceContent('');
      setSummary(null); // Trigger re-summarization
      setInsightError(null);
      // Clear persistence as sources changed
      await updateDoc(doc(db, 'notebooks', activeNotebook.id), {
        summary: null,
        suggestedQuestions: null,
        podcastScript: null
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `sources`);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeNotebook) return;

    setIsExtracting(true);
    try {
      const { title, content } = await extractTextFromFile(file);
      setNewSourceTitle(title);
      setNewSourceContent(content);
      // Reset the input so the same file can be uploaded again if needed
      e.target.value = '';
    } catch (error) {
      console.error("Extraction Error:", error);
      alert(error instanceof Error ? error.message : "Failed to extract text from file.");
      e.target.value = '';
    } finally {
      setIsExtracting(false);
    }
  };

  const handleSendMessage = async () => {
    if (!activeNotebook || !user || !chatInput.trim()) return;
    
    setIsGenerating(true);
    const userMsg = chatInput;
    setChatInput('');

    try {
      let currentChat = activeChat;
      const history = currentChat ? currentChat.messages : [];
      const aiSources: AISource[] = sources.map(s => ({ id: s.id, title: s.title, content: s.content }));
      
      const response = await chatWithSources(aiSources, history, userMsg);
      
      const newMessages: ChatMessage[] = [
        ...history,
        { role: 'user', content: userMsg },
        { role: 'model', content: response }
      ];

      if (currentChat) {
        await updateDoc(doc(db, `notebooks/${activeNotebook.id}/chats`, currentChat.id), {
          messages: newMessages
        });
      } else {
        const docRef = await addDoc(collection(db, `notebooks/${activeNotebook.id}/chats`), {
          notebookId: activeNotebook.id,
          userId: user.uid,
          messages: newMessages,
          createdAt: serverTimestamp()
        });
        setActiveChat({ id: docRef.id, notebookId: activeNotebook.id, userId: user.uid, messages: newMessages, createdAt: Timestamp.now() });
      }
    } catch (error) {
      console.error("Chat Error:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (sources.length === 0 || !activeNotebook || !user) return;
    setIsGeneratingAudio(true);
    try {
      const aiSources: AISource[] = sources.map(s => ({ id: s.id, title: s.title, content: s.content }));
      
      const result = await generateAudioOverview(aiSources, podcastStyle, podcastLanguage, activeNotebook.podcastScript, podcastInstructions);
      
      if (result && result.audio) {
        const audioData = result.audio;
        const chunkSize = 800 * 1024; // 800KB
        const isChunked = audioData.length > chunkSize;

        let saveSuccessful = false;
        let docId = 'session-' + Date.now();

        try {
          // Attempt to save to Firestore
          const docRef = await addDoc(collection(db, `notebooks/${activeNotebook.id}/podcasts`), {
            notebookId: activeNotebook.id,
            userId: user.uid,
            audioBase64: isChunked ? '' : audioData,
            isChunked,
            script: result.script,
            createdAt: serverTimestamp()
          });
          docId = docRef.id;
          saveSuccessful = true;

          if (isChunked) {
            const chunks = [];
            for (let i = 0; i < audioData.length; i += chunkSize) {
              chunks.push(audioData.substring(i, i + chunkSize));
            }

            for (let i = 0; i < chunks.length; i += 5) { // Smaller batches
              const batch = writeBatch(db);
              const chunkSubset = chunks.slice(i, i + 5);
              chunkSubset.forEach((chunkData, idx) => {
                const chunkRef = doc(collection(db, `notebooks/${activeNotebook.id}/podcasts/${docId}/chunks`));
                batch.set(chunkRef, { index: i + idx, data: chunkData, userId: user.uid, createdAt: serverTimestamp() });
              });
              await batch.commit();
              await new Promise(r => setTimeout(r, 200));
            }
          }

          if (!activeNotebook.podcastScript && result.script) {
            await updateDoc(doc(db, 'notebooks', activeNotebook.id), {
              podcastScript: result.script
            });
          }
        } catch (dbError: any) {
          console.warn("Firestore save failed (likely quota). Continuing with session-only audio.", dbError);
          if (dbError.code === 'resource-exhausted' || dbError.message?.includes('exhausted')) {
            setIsFirestoreQuotaExhausted(true);
          }
        }
        
        setActiveTab('podcasts');
        playAudio(audioData, docId);
      }
    } catch (error: any) {
      console.error("Audio Generation Error:", error);
      alert(error.message || "Failed to generate podcast. Please try again.");
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  const deletePodcast = async (id: string, podcastNotebookId: string) => {
    if (!confirm('Delete this podcast from history?')) return;
    try {
      if (activePodcastId === id) stopAudio();
      const notebookId = podcastNotebookId || activeNotebook?.id;
      if (!notebookId) throw new Error("Notebook context missing");
      
      const docRef = doc(db, `notebooks/${notebookId}/podcasts`, id);
      await deleteDoc(docRef);
    } catch (err) {
      console.error("Delete Podcast Error:", err);
      handleFirestoreError(err, OperationType.DELETE, `podcasts/${id}`);
    }
  };

  const fetchFullAudio = async (podcast: Podcast) => {
    if (!podcast.isChunked) return podcast.audioBase64 || '';
    
    try {
      const chunksQuery = query(
        collection(db, `notebooks/${podcast.notebookId}/podcasts/${podcast.id}/chunks`)
      );
      const snapshot = await getDocs(chunksQuery);
      if (snapshot.empty) {
        throw new Error("No audio chunks found for this podcast.");
      }
      const chunks = snapshot.docs.map(d => d.data());
      return chunks
        .sort((a, b) => a.index - b.index)
        .map(c => c.data)
        .join('');
    } catch (err: any) {
      console.error("Failed to fetch audio chunks:", err);
      alert("Could not load full audio. Please check your connection.");
      return '';
    }
  };

  const downloadAudio = async (podcast: Podcast) => {
    try {
      const base64 = await fetchFullAudio(podcast);
      if (!base64) return;
      
      let bytes: Int16Array;
      try {
        const binaryString = atob(base64);
        const len = binaryString.length;
        bytes = new Int16Array(len / 2);
        for (let i = 0; i < len; i += 2) {
          bytes[i / 2] = (binaryString.charCodeAt(i + 1) << 8) | binaryString.charCodeAt(i);
        }
      } catch (err) {
        throw new Error("Failed to process audio data for download.");
      }
    
    // We need to convert Int16 Little Endian to a WAV file or similar for standard consumption
    // For simplicity, we can just download the raw PCM, but WAV header is better.
    // Let's create a WAV blob.
    const sampleRate = 24000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
    const blockAlign = (numChannels * bitsPerSample) / 8;
    const dataSize = bytes.byteLength;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeString = (offset: number, string: string) => {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM - integer
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, 'data');
    view.setUint32(40, dataSize, true);

    const pcmData = new Uint8Array(buffer, 44);
    pcmData.set(new Uint8Array(bytes.buffer));

    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `podcast_overview.wav`;
    a.click();
    URL.revokeObjectURL(url);
    } catch (error: any) {
      alert(error.message || "Failed to download audio.");
    }
  };

  const createWavBlob = (base64: string) => {
    const binaryString = atob(base64);
    const len = binaryString.length;
    const bytes = new Int16Array(len / 2);
    for (let i = 0; i < len; i += 2) {
      bytes[i / 2] = (binaryString.charCodeAt(i + 1) << 8) | binaryString.charCodeAt(i);
    }
    
    const sampleRate = 24000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
    const blockAlign = (numChannels * bitsPerSample) / 8;
    const dataSize = bytes.byteLength;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeString = (offset: number, string: string) => {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM - integer
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, 'data');
    view.setUint32(40, dataSize, true);

    const pcmData = new Uint8Array(buffer, 44);
    pcmData.set(new Uint8Array(bytes.buffer));

    return new Blob([buffer], { type: 'audio/wav' });
  };

  const playAudio = async (base64: string, podcastId: string) => {
    try {
      stopAudio();
      
      let ctx = audioContext;
      if (!ctx || ctx.state === 'closed') {
        ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        setAudioContext(ctx);
      }
      
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const blob = createWavBlob(base64);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      
      // Pitch preservation is true by default in most browsers for HTMLAudioElement
      audio.preservesPitch = true;
      audio.playbackRate = playbackSpeed;
      
      const source = ctx.createMediaElementSource(audio);
      
      // Bass Boost Filter
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowshelf';
      filter.frequency.value = 200;
      filter.gain.value = bassLevel; // Use adjustable bass boost
      
      source.connect(filter);
      filter.connect(ctx.destination);
      
      audio.onended = () => {
        setAudioElement(null);
        setIsPlaying(false);
        setActivePodcastId(null);
        URL.revokeObjectURL(url);
      };

      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch(error => {
          if (error.name !== 'AbortError') {
            console.error("Playback Error:", error);
            alert("Playback failed. Please try again.");
          }
        });
      }

      setAudioElement(audio);
      setBassFilter(filter);
      setIsPlaying(true);
      setActivePodcastId(podcastId);
    } catch (error: any) {
      console.error("Playback Error:", error);
      alert(error.message || "An error occurred during audio playback.");
    }
  };

  const togglePause = async () => {
    if (audioElement) {
      if (isPlaying) {
        audioElement.pause();
        setIsPlaying(false);
      } else {
        try {
          await audioElement.play();
          setIsPlaying(true);
        } catch (error: any) {
          if (error.name !== 'AbortError') {
            console.error("Playback Error:", error);
          }
        }
      }
    }
  };

  const stopAudio = () => {
    if (audioElement) {
      audioElement.pause();
      audioElement.src = "";
      setAudioElement(null);
      setIsPlaying(false);
      setActivePodcastId(null);
    }
  };

  useEffect(() => {
    if (audioElement) {
      audioElement.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed, audioElement]);

  useEffect(() => {
    if (bassFilter) {
      bassFilter.gain.value = bassLevel;
    }
  }, [bassLevel, bassFilter]);

  if (loading) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-[#F8F9FA] text-[#1A1A1A] font-sans">
        <Loader2 className="w-8 h-8 animate-spin text-[#1A73E8] mb-4" />
        <p className="text-sm font-medium opacity-60">Initializing OpenNotebook AI...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-[#F8F9FA] px-6 font-sans">
        <div className="max-w-md w-full text-center">
          <div className="w-16 h-16 bg-[#1A73E8] rounded-2xl flex items-center justify-center mx-auto mb-8 shadow-lg shadow-blue-200">
            <Book className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-4xl font-bold text-[#1A1A1A] mb-4 tracking-tight">OpenNotebook AI</h1>
          <p className="text-[#5F6368] mb-8 leading-relaxed">
            Personalize your AI. Upload documents, links, and text to create a private research space where Gemini only answers from your sources.
          </p>
          <button 
            onClick={handleLogin}
            className="w-full flex items-center justify-center gap-3 bg-white border border-[#DADCE0] text-[#3C4043] py-3 px-6 rounded-lg font-medium hover:bg-[#F1F3F4] transition-colors shadow-sm"
          >
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/0.2.0/google.svg" className="w-5 h-5" alt="Google" />
            Sign in with Google
          </button>
          <p className="mt-6 text-xs text-[#70757A]">
            Free, unlimited, and private. Your data stays in your personal notebook.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-full flex bg-[#F8F9FA] text-[#1A1A1A] font-sans overflow-hidden">
      {/* Sidebar */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div 
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 320, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            className="h-full border-r border-[#DADCE0] bg-white flex flex-col z-20"
          >
            <div className="p-4 border-bottom border-[#DADCE0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 bg-[#1A73E8] rounded-lg flex items-center justify-center">
                  <Book className="w-5 h-5 text-white" />
                </div>
                <span className="font-bold text-lg tracking-tight">OpenNotebook</span>
              </div>
              <button onClick={() => setIsSidebarOpen(false)} className="p-2 hover:bg-[#F1F3F4] rounded-full text-[#5F6368]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-1">
              <div className="flex items-center justify-between mb-2 px-2">
                <span className="text-xs font-bold text-[#5F6368] uppercase tracking-wider">My Notebooks</span>
                <button 
                  onClick={createNotebook}
                  className="p-1 hover:bg-[#E8F0FE] rounded text-[#1A73E8]"
                  title="New Notebook"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {notebooks.map(notebook => (
                <div 
                  key={notebook.id}
                  onClick={() => {
                    setActiveNotebook(notebook);
                    setActiveChat(null);
                    setSummary(null);
                    setSuggestedQuestions([]);
                    stopAudio();
                  }}
                  className={`group flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-colors ${activeNotebook?.id === notebook.id ? 'bg-[#E8F0FE] text-[#1A73E8]' : 'hover:bg-[#F1F3F4] text-[#3C4043]'}`}
                >
                  <FileText className={`w-5 h-5 ${activeNotebook?.id === notebook.id ? 'text-[#1A73E8]' : 'text-[#5F6368]'}`} />
                  <span className="flex-1 truncate font-medium text-sm">{notebook.title}</span>
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteNotebook(notebook.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-white rounded text-[#D93025]"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            <div className="p-4 border-t border-[#DADCE0]">
              <div className="flex items-center gap-3 p-3">
                <img src={user.photoURL || ''} className="w-8 h-8 rounded-full border border-[#DADCE0]" alt="Avatar" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{user.displayName}</p>
                </div>
                <button onClick={handleLogout} className="p-2 hover:bg-[#F1F3F4] rounded-full text-[#5F6368]">
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#F8F9FA]">
        {/* Header */}
        <header className="h-16 border-b border-[#DADCE0] bg-white px-6 flex items-center justify-between">
          <div className="flex items-center gap-4">
            {!isSidebarOpen && (
              <button 
                onClick={() => setIsSidebarOpen(true)}
                className="p-2 hover:bg-[#F1F3F4] rounded-full text-[#5F6368]"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
            <h2 className="font-bold text-xl truncate">
              {activeNotebook ? activeNotebook.title : 'Welcome to OpenNotebook'}
            </h2>
          </div>
          
          <div className="flex items-center gap-2">
            {activeNotebook && (
               <button 
                onClick={() => setIsAddingSource(true)}
                className="flex items-center gap-2 bg-[#1A73E8] text-white px-4 py-2 rounded-lg font-medium hover:bg-[#185ABC] transition-colors shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Add Source
              </button>
            )}
          </div>
        </header>

        {activeNotebook ? (
          <div className="flex-1 flex overflow-hidden">
            {/* Column 1: Sources (Library) */}
            <div className="w-[300px] border-r border-[#DADCE0] flex flex-col bg-white">
              <div className="p-6 border-b border-[#F1F3F4] flex items-center justify-between">
                 <h3 className="font-bold text-sm uppercase tracking-wider text-[#5F6368]">Sources</h3>
                 <button onClick={() => setIsAddingSource(true)} className="p-1 hover:bg-[#E8F0FE] rounded text-[#1A73E8]">
                   <Plus className="w-4 h-4" />
                 </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-2">
                {sources.length === 0 ? (
                  <div className="text-center py-10 opacity-40">
                    <Paperclip className="w-8 h-8 mx-auto mb-2" />
                    <p className="text-xs">No sources yet</p>
                  </div>
                ) : (
                  sources.map(s => (
                    <div key={s.id} className="flex items-center gap-3 p-3 bg-[#F8F9FA] rounded-xl group border border-transparent hover:border-[#DADCE0] transition-all">
                      <div className="w-8 h-8 min-w-[32px] rounded bg-white border border-[#DADCE0] flex items-center justify-center text-[#1A73E8]">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{s.title}</p>
                      </div>
                      <button 
                        onClick={() => deleteDoc(doc(db, `notebooks/${activeNotebook.id}/sources`, s.id))}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:bg-white rounded text-[#D93025]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Column 2: Dashboard/Insights */}
            <div className="flex-1 flex flex-col bg-[#F1F3F4]/30 overflow-hidden">
              <div className="h-14 border-b border-[#DADCE0] bg-white flex items-center px-6 gap-6">
                {[
                  { id: 'guide', label: 'Podcast Overview', icon: Headphones },
                  { id: 'podcasts', label: 'Audio History', icon: Play }
                ].map(tab => (
                  <button 
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`flex items-center gap-2 h-full text-sm font-bold border-b-2 transition-all ${
                      activeTab === tab.id 
                        ? 'border-[#1A73E8] text-[#1A73E8]' 
                        : 'border-transparent text-[#5F6368] hover:text-[#3C4043]'
                    }`}
                  >
                    <tab.icon className="w-4 h-4" />
                    {tab.label}
                    {tab.id === 'podcasts' && podcasts.length > 0 && (
                      <span className="ml-1 bg-[#E8F0FE] text-[#1A73E8] px-1.5 py-0.5 rounded text-[10px]">{podcasts.length}</span>
                    )}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto relative" id="main-content-scroll">
                {/* Quota Banner */}
                <AnimatePresence>
                  {(insightError || isFirestoreQuotaExhausted) && (
                    <motion.div 
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="bg-[#1A73E8] text-white p-4 sticky top-0 z-30 shadow-md flex items-center justify-between overflow-hidden"
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-white/20 rounded-lg">
                          <Sparkles className="w-5 h-5 text-white" />
                        </div>
                        <div>
                          <p className="font-bold text-sm">
                            {isFirestoreQuotaExhausted ? "Daily Database Quota Reached" : "AI Quota Limit Reached"}
                          </p>
                          <p className="text-xs opacity-90">
                            {isFirestoreQuotaExhausted 
                              ? "Your podcast is ready to play but cannot be saved to history until tomorrow. Free standard persistent writes have been exhausted."
                              : insightError}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                         <button 
                          onClick={() => {
                            setInsightError(null);
                            setIsFirestoreQuotaExhausted(false);
                          }}
                          className="px-4 py-1.5 bg-white text-[#1A73E8] rounded-full text-xs font-bold hover:bg-opacity-90 transition-all"
                         >
                           Dismiss
                         </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="p-8 lg:p-12">
                <div className="max-w-5xl mx-auto w-full">
                  {activeTab === 'guide' ? (
                    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-300">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <Sparkles className="w-4 h-4 text-[#1A73E8]" />
                            <span className="text-[10px] font-bold text-[#1A73E8] uppercase tracking-[0.2em]">Active Engine</span>
                          </div>
                          <h3 className="text-3xl font-bold tracking-tight text-[#1A1A1A]">Advanced AI Podcast Transformation Engine</h3>
                          <p className="text-[#5F6368] mt-1">Convert complex sources into professional, long-form listening experiences (No time limits)</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <button 
                            onClick={handleGenerateAudio}
                            disabled={isGeneratingAudio || sources.length === 0}
                            className="flex items-center gap-2 bg-[#1A73E8] text-white px-8 py-3 rounded-full font-bold hover:bg-[#185ABC] transition-all disabled:opacity-40 shadow-md hover:shadow-lg active:scale-95 text-lg"
                          >
                            {isGeneratingAudio ? <Loader2 className="w-6 h-6 animate-spin" /> : <Headphones className="w-6 h-6" />}
                            Generate Podcast
                          </button>
                        </div>
                      </div>

                      {/* Language Selection */}
                      <div className="bg-white p-8 rounded-[32px] border border-[#DADCE0] shadow-sm">
                        <div className="flex items-center gap-2 mb-6">
                          <MessageSquare className="w-4 h-4 text-[#1A73E8]" />
                          <label className="block text-sm font-bold text-[#5F6368] uppercase tracking-wider">Output Language</label>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {LANGUAGES.map(lang => (
                            <button
                              key={lang.id}
                              onClick={() => setPodcastLanguage(lang.id)}
                              className={`px-6 py-2.5 rounded-full text-sm font-bold transition-all border-2 ${
                                podcastLanguage === lang.id 
                                  ? 'bg-[#1A73E8] border-[#1A73E8] text-white shadow-md' 
                                  : 'bg-white border-[#F1F3F4] text-[#5F6368] hover:border-[#DADCE0]'
                              }`}
                            >
                              {lang.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Styles Selection */}
                      <div className="bg-white p-8 rounded-[32px] border border-[#DADCE0] shadow-sm">
                        <div className="flex items-center gap-2 mb-6">
                          <Settings className="w-4 h-4 text-[#1A73E8]" />
                          <label className="block text-sm font-bold text-[#5F6368] uppercase tracking-wider">Select Podcast Style</label>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {PODCAST_STYLES.map(style => (
                            <button
                              key={style.id}
                              onClick={() => setPodcastStyle(style.id)}
                              className={`text-left p-5 rounded-2xl border-2 transition-all group ${
                                podcastStyle === style.id 
                                  ? 'border-[#1A73E8] bg-[#E8F0FE] shadow-md' 
                                  : 'border-[#F1F3F4] hover:border-[#DADCE0] hover:bg-[#F8F9FA]'
                              }`}
                            >
                              <p className={`font-bold mb-1 ${podcastStyle === style.id ? 'text-[#1A73E8]' : 'text-[#1A1A1A]'}`}>
                                {style.label}
                              </p>
                              <p className="text-xs text-[#5F6368] leading-relaxed">{style.description}</p>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Mood Presets */}
                      <div className="bg-white p-8 rounded-[32px] border border-[#DADCE0] shadow-sm">
                        <div className="flex items-center gap-2 mb-6">
                          <Sparkles className="w-4 h-4 text-[#1A73E8]" />
                          <label className="block text-sm font-bold text-[#5F6368] uppercase tracking-wider">Quick Mood Tuning</label>
                        </div>
                        <div className="flex flex-wrap gap-3">
                          {MOOD_PRESETS.map(mood => (
                            <button
                              key={mood.label}
                              onClick={() => setPodcastInstructions(prev => prev.includes(mood.instruction) ? prev : prev ? `${prev} ${mood.instruction}` : mood.instruction)}
                              className="flex items-center gap-2 px-4 py-2 bg-[#F8F9FA] hover:bg-[#E8F0FE] border border-[#DADCE0] hover:border-[#1A73E8] rounded-xl text-sm font-medium transition-all group"
                            >
                              <span>{mood.icon}</span>
                              <span className="text-[#3C4043] group-hover:text-[#1A73E8]">{mood.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Optional Instructions Box */}
                      <div className="bg-white p-8 rounded-[32px] border border-[#DADCE0] shadow-sm">
                        <div className="flex items-center gap-2 mb-4">
                          <Sparkles className="w-4 h-4 text-[#1A73E8]" />
                          <label className="block text-sm font-bold text-[#5F6368] uppercase tracking-wider">Podcast Instructions (Optional)</label>
                        </div>
                        <textarea 
                          value={podcastInstructions}
                          onChange={(e) => setPodcastInstructions(e.target.value)}
                          placeholder="Style, tone, language, or specific instructions (e.g., 'Discuss in Hindi casual style', 'Gen Z energetic tone', 'Suspenseful and cinematic feel')..."
                          className="w-full p-5 bg-[#F8F9FA] border border-[#DADCE0] rounded-2xl text-base focus:outline-none focus:ring-2 focus:ring-[#1A73E8] transition-all h-32 resize-none"
                        />
                      </div>

                      {isGenerating || (!summary && sources.length > 0) ? (
                        <div className="space-y-6 animate-pulse">
                          <div className="flex items-center gap-2 text-[#1A73E8] font-bold">
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Analyzing your sources...</span>
                          </div>
                          <div className="h-64 bg-white rounded-[32px] border border-[#DADCE0]"></div>
                          <div className="h-24 bg-white rounded-2xl w-3/4 border border-[#DADCE0]"></div>
                        </div>
                      ) : summary ? (
                        <div className="space-y-10">
                          <div className="bg-white p-10 rounded-[32px] border border-[#DADCE0] shadow-sm relative overflow-hidden">
                            <div className="absolute top-0 left-0 w-2 h-full bg-[#1A73E8]"></div>
                            <h4 className="text-xs font-bold text-[#5F6368] uppercase tracking-wider mb-6">Source Insights & Summary</h4>
                            <div className="prose prose-blue max-w-none prose-headings:mb-6 prose-p:text-[#3C4043] prose-p:leading-relaxed prose-p:text-lg">
                              <ReactMarkdown>{summary}</ReactMarkdown>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="h-[50vh] flex flex-col items-center justify-center text-center">
                           <div className="w-20 h-20 bg-white rounded-3xl flex items-center justify-center shadow-sm border border-[#DADCE0] mb-6">
                             <Headphones className="w-10 h-10 text-[#1A73E8] opacity-20" />
                           </div>
                           <h4 className="text-xl font-bold text-[#3C4043] mb-2">Ready to Podcast</h4>
                           <p className="text-[#5F6368] max-w-xs mx-auto">Add text or files on the left to see your overview and generate a podcast.</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-300">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-3xl font-bold tracking-tight text-[#1A1A1A]">Audio History</h3>
                          <p className="text-[#5F6368] mt-1">Review and replay your generated podcasts</p>
                        </div>
                        <div className="bg-white px-4 py-2 border border-[#DADCE0] rounded-full text-sm font-bold text-[#1A73E8]">
                          {podcasts.length} saved
                        </div>
                      </div>

                      <div className="grid gap-6">
                        {podcasts.length === 0 ? (
                          <div className="text-center py-24 bg-white rounded-[40px] border-2 border-dashed border-[#DADCE0]">
                            <Headphones className="w-16 h-16 text-[#DADCE0] mx-auto mb-4" />
                            <p className="text-[#3C4043] text-lg font-medium">Your library is empty</p>
                            <button onClick={() => setActiveTab('guide')} className="mt-4 text-[#1A73E8] font-bold hover:bg-[#E8F0FE] px-6 py-2 rounded-full transition-all">Generate your first audio overview</button>
                          </div>
                        ) : (
                          podcasts.map((podcast) => (
                            <div 
                              key={podcast.id} 
                              className={`p-8 rounded-[40px] border transition-all duration-300 ${
                                activePodcastId === podcast.id 
                                  ? 'bg-[#E8F0FE] border-[#1A73E8] shadow-lg scale-[1.02]' 
                                  : 'bg-white border-[#DADCE0] hover:border-[#1A73E8] hover:shadow-md'
                              }`}
                            >
                              <div className="flex items-start justify-between mb-4">
                                <div className="flex items-center gap-4">
                                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${activePodcastId === podcast.id ? 'bg-[#1A73E8] text-white' : 'bg-[#F1F3F4] text-[#5F6368]'}`}>
                                    <Headphones className="w-6 h-6" />
                                  </div>
                                  <div>
                                    <p className="font-bold text-[#1A1A1A]">
                                      {podcast.script?.match(/# TITLE:\s*(.*)/)?.[1] || "Deep Dive Audio Overview"}
                                    </p>
                                    <p className="text-xs text-[#70757A]">{podcast.createdAt?.toDate().toLocaleDateString()} • {podcast.createdAt?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button 
                                    onClick={() => downloadAudio(podcast)}
                                    className="p-2 hover:bg-[#D2E3FC] rounded-full text-[#1A73E8]"
                                    title="Download"
                                  >
                                    <Download className="w-5 h-5" />
                                  </button>
                                  <button 
                                    onClick={() => deletePodcast(podcast.id, podcast.notebookId)}
                                    className="p-2 hover:bg-red-50 rounded-full text-[#D93025]"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-5 h-5" />
                                  </button>
                                </div>
                              </div>

                              {podcast.script && (
                                <div className="mb-6 bg-[#F8F9FA] p-6 rounded-3xl border border-[#DADCE0] overflow-y-auto max-h-[400px] shadow-inner scrollbar-thin">
                                  <div className="flex items-center gap-2 mb-4">
                                    <Sparkles className="w-4 h-4 text-[#1A73E8]" />
                                    <span className="text-[10px] font-bold text-[#5F6368] uppercase tracking-wider">Generated Podcast Transcript</span>
                                  </div>
                                  <div className="prose prose-sm max-w-none prose-p:text-[#3C4043] prose-p:leading-relaxed prose-headings:text-[#1A1A1A] prose-headings:font-bold prose-headings:mb-4">
                                    <ReactMarkdown>{podcast.script}</ReactMarkdown>
                                  </div>
                                </div>
                              )}
                              
                              <div className="flex items-center justify-between pt-2 border-t border-[#DADCE0]/50 mt-4">
                                <div className="flex items-center gap-4">
                                  <button 
                                    onClick={async () => {
                                      if (activePodcastId === podcast.id) {
                                        togglePause();
                                      } else {
                                        const fullAudio = await fetchFullAudio(podcast);
                                        if (fullAudio) playAudio(fullAudio, podcast.id);
                                      }
                                    }}
                                    className="w-12 h-12 bg-[#1A73E8] text-white rounded-full flex items-center justify-center hover:bg-[#185ABC] transition-all shadow-lg"
                                  >
                                    {activePodcastId === podcast.id && isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-1" />}
                                  </button>
                                  
                                  <div className="flex flex-col">
                                    <span className="text-[10px] font-bold text-[#5F6368] mb-1 uppercase">Speed</span>
                                    <div className="flex bg-[#F1F3F4] p-1 rounded-lg">
                                      {[1, 1.5, 2, 2.5, 3].map(s => (
                                        <button 
                                          key={s}
                                          onClick={(e) => { e.stopPropagation(); setPlaybackSpeed(s); }}
                                          className={`px-2 py-1 text-[10px] font-bold rounded ${playbackSpeed === s ? 'bg-white text-[#1A73E8] shadow-sm' : 'text-[#70757A] hover:bg-gray-200'}`}
                                        >
                                          {s}x
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  <div className="flex flex-col">
                                    <span className="text-[10px] font-bold text-[#5F6368] mb-1 uppercase">Bass</span>
                                    <div className="flex bg-[#F1F3F4] p-1 rounded-lg">
                                      {[0, 5, 8, 12, 15].map(b => (
                                        <button 
                                          key={b}
                                          onClick={(e) => { e.stopPropagation(); setBassLevel(b); }}
                                          className={`px-2 py-1 text-[10px] font-bold rounded ${bassLevel === b ? 'bg-white text-[#1A73E8] shadow-sm' : 'text-[#70757A] hover:bg-gray-200'}`}
                                        >
                                          {b === 0 ? 'None' : b === 8 ? 'Deep' : b === 15 ? 'Max' : `${b}`}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                </div>

                                {activePodcastId === podcast.id && (
                                  <div className="flex items-center gap-2">
                                    <div className="flex space-x-1">
                                      {[1, 2, 3].map(i => (
                                        <div key={i} className={`w-1 h-3 bg-[#1A73E8] rounded-full animate-pulse`} style={{ animationDelay: `${i * 0.1}s` }}></div>
                                      ))}
                                    </div>
                                    <span className="text-xs font-bold text-[#1A73E8]">PLAYING</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center bg-[#F8F9FA] p-12">
            <div className="w-24 h-24 bg-white rounded-3xl flex items-center justify-center shadow-sm mb-8 border border-[#DADCE0]">
              <Search className="w-12 h-12 text-[#DADCE0]" />
            </div>
            <h2 className="text-3xl font-bold mb-4">Your research starts here</h2>
            <p className="text-[#5F6368] max-w-lg mb-8 leading-relaxed">
              Select an existing notebook from the sidebar or create a new one to start organizing your sources and generating AI insights.
            </p>
            <button 
              onClick={createNotebook}
              className="px-8 py-3 bg-[#1A73E8] text-white rounded-xl font-bold hover:bg-[#185ABC] transition-all shadow-lg shadow-blue-100 flex items-center gap-2"
            >
              <Plus className="w-5 h-5" />
              Create my first notebook
            </button>
          </div>
        )}
      </div>

      {/* Add Source Modal */}
      <AnimatePresence>
        {isAddingSource && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAddingSource(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="bg-white rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl z-10"
            >
              <div className="p-6 border-b border-[#DADCE0] flex items-center justify-between bg-[#F8F9FA]">
                <h3 className="font-bold text-xl">Add New Source</h3>
                <button onClick={() => setIsAddingSource(false)} className="p-2 hover:bg-[#E8EAED] rounded-full text-[#5F6368]">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-8 space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-[#5F6368] uppercase mb-2 tracking-wider">Upload Document</label>
                    <div className="relative group">
                      <input 
                        type="file" 
                        accept=".pdf,.docx,.txt"
                        onChange={handleFileUpload}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                      />
                      <div className="border-2 border-dashed border-[#DADCE0] rounded-xl p-6 text-center group-hover:border-[#1A73E8] group-hover:bg-[#E8F0FE] transition-all">
                        {isExtracting ? (
                          <div className="flex flex-col items-center gap-2">
                            <Loader2 className="w-8 h-8 animate-spin text-[#1A73E8]" />
                            <p className="text-sm font-medium">Extracting text...</p>
                          </div>
                        ) : newSourceContent ? (
                          <div className="flex flex-col items-center gap-2">
                            <div className="w-10 h-10 bg-green-100 text-green-600 rounded-full flex items-center justify-center">
                              <Plus className="w-6 h-6" />
                            </div>
                            <p className="text-sm font-bold text-green-600">Text successfully extracted!</p>
                            <p className="text-xs text-[#70757A]">Title: {newSourceTitle}</p>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-2">
                            <Paperclip className="w-8 h-8 text-[#5F6368] group-hover:text-[#1A73E8]" />
                            <p className="text-sm font-medium text-[#3C4043]">Click or drag PDF, DOCX, or TXT</p>
                            <p className="text-xs text-[#70757A]">Limit 10MB per file</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="col-span-2">
                    <div className="flex items-center gap-4 my-2">
                      <div className="h-px flex-1 bg-[#DADCE0]"></div>
                      <span className="text-[10px] font-bold text-[#70757A] uppercase">Or Paste Text</span>
                      <div className="h-px flex-1 bg-[#DADCE0]"></div>
                    </div>
                  </div>

                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-[#5F6368] uppercase mb-2 tracking-wider">Source Title</label>
                    <input 
                      type="text" 
                      value={newSourceTitle}
                      onChange={(e) => setNewSourceTitle(e.target.value)}
                      placeholder="e.g., Research Paper on AI Ethics"
                      className="w-full bg-[#F8F9FA] rounded-xl px-4 py-3 border border-[#DADCE0] focus:ring-2 focus:ring-[#1A73E8] outline-none"
                    />
                  </div>
                </div>
                <div>
                   <label className="block text-xs font-bold text-[#5F6368] uppercase mb-2 tracking-wider">Content / Text</label>
                   <textarea 
                    value={newSourceContent}
                    onChange={(e) => setNewSourceContent(e.target.value)}
                    placeholder="Paste the text from your document or website here..."
                    className="w-full bg-[#F8F9FA] rounded-xl px-4 py-4 border border-[#DADCE0] focus:ring-2 focus:ring-[#1A73E8] outline-none min-h-[300px] resize-none"
                  />
                  <p className="mt-2 text-xs text-[#70757A] flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-blue-500" />
                    Our AI will analyze this text to help you research better.
                  </p>
                </div>
              </div>
              <div className="p-6 bg-[#F8F9FA] border-t border-[#DADCE0] flex justify-end gap-3">
                <button 
                  onClick={() => setIsAddingSource(false)}
                  className="px-6 py-2 rounded-lg font-medium hover:bg-[#E8EAED] transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={addSource}
                  disabled={!newSourceTitle || !newSourceContent}
                  className="px-6 py-2 bg-[#1A73E8] text-white rounded-lg font-medium hover:bg-[#185ABC] transition-colors shadow-sm disabled:opacity-40"
                >
                  Add to Notebook
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
