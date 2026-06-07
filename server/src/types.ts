export interface Session {
  sessionId: string;
  meetingCode: string;
  startedAt: number;
  wsUrl: string;
}

export interface AudioChunk {
  sessionId: string;
  seq: number;
  timestamp: number;
  pcm: Buffer; // Int16LE, 16kHz mono
}

export interface SpeakerSegment {
  speakerId: string;
  startMs: number;
  endMs: number;
  embeddingMean: number[]; // 768-dim wav2vec mean over segment
}

export interface AcousticFeatures {
  sessionId: string;
  timestamp: number;
  speakerId: string;
  energyLevel: number;       // 0–1
  pitchVariance: number;     // normalized
  speechRate: number;        // syllables/sec estimate
  hesitationScore: number;   // 0–1
  mirroringCoeff: number;    // cosine similarity shift toward last speaker
}

export interface GraphNode {
  id: string;
  type: "speaker" | "timewindow";
  speakerId?: string;
  windowMs?: number;
  features?: AcousticFeatures;
}

export interface GraphEdge {
  source: string;
  target: string;
  weight: number;
  type: "influence" | "energy_flow" | "engagement";
}

export interface GraphDiff {
  sessionId: string;
  ts: number;
  addedNodes: GraphNode[];
  updatedNodes: GraphNode[];
  addedEdges: GraphEdge[];
  updatedEdges: GraphEdge[];
}

export interface MeetingNote {
  id: string;
  type: 'decision' | 'action' | 'topic' | 'highlight';
  text: string;
  speaker: string;
  timestampMs: number;
  confidence: number; // 0-1
  acousticTrigger: 'consensus' | 'energy_peak' | 'hesitation' | 'dropout';
}

export interface KGraphNode {
  id: string;
  type: 'speaker' | 'decision' | 'topic' | 'action';
  label: string;
  weight: number;
}

export interface KGraphEdge {
  source: string;
  target: string;
  type: 'spoke_about' | 'decided' | 'influenced';
  label?: string;
}
