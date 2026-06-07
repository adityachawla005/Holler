export interface GraphNode {
  id: string;
  type: "speaker" | "timewindow";
  speakerId?: string;
  windowMs?: number;
  features?: AcousticFeatures;
  // D3 simulation state
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
}

export interface GraphEdge {
  source: string | GraphNode;
  target: string | GraphNode;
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

export interface AcousticFeatures {
  sessionId: string;
  timestamp: number;
  speakerId: string;
  energyLevel: number;
  pitchVariance: number;
  speechRate: number;
  hesitationScore: number;
  mirroringCoeff: number;
}

export interface MeetingNote {
  id: string;
  type: 'decision' | 'action' | 'topic' | 'highlight';
  text: string;
  speaker: string;
  timestampMs: number;
  confidence: number;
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
