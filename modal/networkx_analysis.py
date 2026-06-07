"""
modal/networkx_analysis.py
NetworkX-based post-meeting graph analysis
Called via HTTP POST /analyze from the Node server after session ends
"""

from __future__ import annotations

import modal
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import Any

app_modal = modal.App("holler-networkx")

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "networkx==3.3",
        "scipy==1.13.0",
        "fastapi==0.111.0",
        "uvicorn==0.29.0",
        "pydantic==2.7.1",
    )
)

with image.imports():
    import networkx as nx
    from networkx.algorithms.community import greedy_modularity_communities


# ─── Request / Response models ────────────────────────────────────────────────

class NodeData(BaseModel):
    id: str
    type: str
    speakerId: str | None = None
    windowMs: int | None = None

class EdgeData(BaseModel):
    source: str
    target: str
    weight: float
    type: str

class AnalyzeRequest(BaseModel):
    sessionId: str
    nodes: list[NodeData]
    edges: list[EdgeData]


# ─── Core analysis logic ──────────────────────────────────────────────────────

def run_analysis(session_id: str, nodes: list[NodeData], edges: list[EdgeData]) -> dict[str, Any]:
    """
    Build a NetworkX graph from the session data and compute:
    - degree_centrality per speaker
    - betweenness_centrality per speaker
    - community detection via greedy_modularity_communities
    - influence_timeline: dominant speaker per 5s window by edge weight sum
    """
    G = nx.DiGraph()

    # Add nodes
    for node in nodes:
        attrs: dict[str, Any] = {"type": node.type}
        if node.speakerId:
            attrs["speakerId"] = node.speakerId
        if node.windowMs is not None:
            attrs["windowMs"] = node.windowMs
        G.add_node(node.id, **attrs)

    # Add edges with weight
    for edge in edges:
        G.add_edge(edge.source, edge.target, weight=edge.weight, etype=edge.type)

    # Extract speaker node IDs only
    speaker_nodes = [
        n for n, d in G.nodes(data=True) if d.get("type") == "speaker"
    ]

    if len(speaker_nodes) == 0:
        return {
            "centrality": {},
            "betweenness": {},
            "communities": [],
            "influence_timeline": [],
        }

    # ── Degree centrality ─────────────────────────────────────────────────────
    full_degree_centrality = nx.degree_centrality(G)
    centrality: dict[str, float] = {}
    for node_id in speaker_nodes:
        node_data = G.nodes[node_id]
        speaker_id = node_data.get("speakerId", node_id)
        centrality[speaker_id] = round(full_degree_centrality.get(node_id, 0.0), 4)

    # ── Betweenness centrality ────────────────────────────────────────────────
    # Use undirected version for betweenness to capture bridging role
    G_undirected = G.to_undirected()
    full_betweenness = nx.betweenness_centrality(G_undirected, normalized=True, weight="weight")
    betweenness: dict[str, float] = {}
    for node_id in speaker_nodes:
        node_data = G.nodes[node_id]
        speaker_id = node_data.get("speakerId", node_id)
        betweenness[speaker_id] = round(full_betweenness.get(node_id, 0.0), 4)

    # ── Community detection ───────────────────────────────────────────────────
    # greedy_modularity_communities works on undirected graph
    # Only run on subgraph of speaker nodes to keep communities meaningful
    speaker_subgraph = G_undirected.subgraph(speaker_nodes)
    communities_raw: list[list[str]] = []
    if len(speaker_subgraph.nodes) > 0:
        try:
            raw_communities = greedy_modularity_communities(
                speaker_subgraph, weight="weight"
            )
            for community_set in raw_communities:
                community_speakers: list[str] = []
                for node_id in sorted(community_set):
                    node_data = G.nodes[node_id]
                    speaker_id = node_data.get("speakerId", node_id)
                    community_speakers.append(speaker_id)
                communities_raw.append(community_speakers)
        except Exception:
            # Fall back to each speaker in its own community
            for node_id in speaker_nodes:
                node_data = G.nodes[node_id]
                speaker_id = node_data.get("speakerId", node_id)
                communities_raw.append([speaker_id])

    # ── Influence timeline ─────────────────────────────────────────────────────
    # For each 5s time window, find the dominant speaker by summing outgoing
    # edge weights from speaker nodes to that window node
    WINDOW_MS = 5000
    window_influence: dict[int, dict[str, float]] = {}

    for edge in edges:
        source_data = G.nodes.get(edge.source, {})
        target_data = G.nodes.get(edge.target, {})

        if source_data.get("type") == "speaker" and target_data.get("type") == "timewindow":
            window_ms = target_data.get("windowMs", 0)
            speaker_id = source_data.get("speakerId", edge.source)
            if window_ms not in window_influence:
                window_influence[window_ms] = {}
            window_influence[window_ms][speaker_id] = (
                window_influence[window_ms].get(speaker_id, 0.0) + edge.weight
            )

    influence_timeline: list[dict[str, Any]] = []
    for window_ms in sorted(window_influence.keys()):
        speaker_scores = window_influence[window_ms]
        if not speaker_scores:
            continue
        dominant_speaker = max(speaker_scores, key=lambda s: speaker_scores[s])
        total_weight = sum(speaker_scores.values())
        dominant_score = speaker_scores[dominant_speaker] / total_weight if total_weight > 0 else 0.0
        influence_timeline.append({
            "windowMs": window_ms,
            "dominant": dominant_speaker,
            "score": round(dominant_score, 4),
        })

    return {
        "centrality": centrality,
        "betweenness": betweenness,
        "communities": communities_raw,
        "influence_timeline": influence_timeline,
    }


# ─── FastAPI app ──────────────────────────────────────────────────────────────

web_app = FastAPI(title="Holler NetworkX Analysis")


@web_app.post("/analyze")
async def analyze_endpoint(body: AnalyzeRequest):
    """
    POST /analyze
    Accepts { sessionId, nodes, edges } and returns NetworkX analysis results.
    """
    if not body.sessionId:
        raise HTTPException(status_code=400, detail="sessionId required")

    result = run_analysis(body.sessionId, body.nodes, body.edges)
    return JSONResponse(content=result)


@app_modal.function(image=image)
@modal.asgi_app()
def fastapi_app():
    return web_app
